from flask import Flask, render_template, request, jsonify, send_from_directory, session
from flask_cors import CORS
from flask_socketio import SocketIO, emit, join_room, leave_room
from pywebpush import webpush, WebPushException
import sqlite3
import json
import random
import secrets
import qrcode
import io
import base64
import hashlib
from datetime import datetime, timedelta
import os
import threading
import time

app = Flask(__name__)
app.config['SECRET_KEY'] = secrets.token_hex(16)
CORS(app)
socketio = SocketIO(app, cors_allowed_origins="*")

DB_NAME = 'rental.db'

VAPID_PRIVATE_KEY = ""
VAPID_PUBLIC_KEY = ""
VAPID_CLAIMS = {"sub": "mailto:admin@rentalapp.com"}

def get_db():
    conn = sqlite3.connect(DB_NAME)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    """Инициализация базы данных"""
    from database import init_db as db_init
    db_init()

# ========== СТАТИСТИКА ==========
@app.route('/api/stats')
def get_stats():
    db = get_db()
    flats_count = db.execute("SELECT COUNT(*) FROM flats").fetchone()[0]
    cities_count = db.execute("SELECT COUNT(*) FROM cities").fetchone()[0]
    db.close()
    return jsonify({
        'flats_count': flats_count,
        'cities_count': cities_count,
        'houses_count': 10
    })

# ========== ОСНОВНЫЕ МАРШРУТЫ ==========
@app.route('/')
@app.route('/renter/v2/start')
def index():
    return render_template('index.html')

@app.route('/static/js/<path:filename>')
def serve_js(filename):
    return send_from_directory('static/js', filename)

@app.route('/sw.js')
def serve_sw():
    return send_from_directory('/var/www/arenda', 'sw.js', mimetype='application/javascript')

@app.route('/static/css/<path:filename>')
def serve_css(filename):
    return send_from_directory('static/css', filename)

@app.route('/static/<path:filename>')
def serve_static(filename):
    return send_from_directory('static', filename)

# ========== API ДЛЯ КВАРТИР ==========
@app.route('/api/cities')
def get_cities():
    db = get_db()
    cities = db.execute("SELECT id, name, latitude, longitude FROM cities").fetchall()
    db.close()
    return jsonify([dict(city) for city in cities])

@app.route('/api/flats')
def get_flats():
    city_id = request.args.get('city_id', 1)
    has_parking = request.args.get('has_parking', '')
    
    db = get_db()
    query = '''
        SELECT f.*, c.name as city_name 
        FROM flats f
        JOIN cities c ON f.city_id = c.id
        WHERE f.city_id = ?
    '''
    params = [city_id]
    
    if has_parking == 'true':
        query += ' AND f.has_parking = 1'
    
    flats = db.execute(query, params).fetchall()
    db.close()
    
    result = []
    for flat in flats:
        flat_dict = dict(flat)
        flat_dict['photos'] = json.loads(flat_dict['photos']) if flat_dict['photos'] else []
        flat_dict['amenities'] = json.loads(flat_dict['amenities']) if flat_dict['amenities'] else []
        result.append(flat_dict)
    
    return jsonify(result)

@app.route('/api/flats/<int:flat_id>')
def get_flat(flat_id):
    db = get_db()
    flat = db.execute('''
        SELECT f.*, c.name as city_name 
        FROM flats f
        JOIN cities c ON f.city_id = c.id
        WHERE f.id = ?
    ''', (flat_id,)).fetchone()
    db.close()
    
    if flat:
        flat_dict = dict(flat)
        flat_dict['photos'] = json.loads(flat_dict['photos']) if flat_dict['photos'] else []
        flat_dict['amenities'] = json.loads(flat_dict['amenities']) if flat_dict['amenities'] else []
        return jsonify(flat_dict)
    return jsonify({'error': 'Квартира не найдена'}), 404

# ========== API ДЛЯ БРОНИРОВАНИЯ ==========
@app.route('/api/bookings', methods=['POST'])
def create_booking():
    data = request.json
    
    required_fields = ['flat_id', 'user_name', 'user_phone', 'user_email', 'start_date', 'end_date']
    for field in required_fields:
        if field not in data:
            return jsonify({'error': f'Поле {field} обязательно'}), 400
    
    db = get_db()
    
    existing = db.execute('''
        SELECT id FROM bookings 
        WHERE flat_id = ? AND status != 'cancelled'
        AND ((start_date <= ? AND end_date >= ?) OR (start_date <= ? AND end_date >= ?))
    ''', (data['flat_id'], data['end_date'], data['start_date'], data['end_date'], data['start_date'])).fetchone()
    
    if existing:
        db.close()
        return jsonify({'error': 'Квартира уже забронирована на выбранные даты'}), 409
    
    cursor = db.execute('''
        INSERT INTO users (name, phone, email)
        VALUES (?, ?, ?)
    ''', (data['user_name'], data['user_phone'], data['user_email']))
    user_id = cursor.lastrowid
    
    cursor = db.execute('''
        INSERT INTO bookings (flat_id, user_id, user_name, user_phone, user_email, start_date, end_date, status, total_amount)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)
    ''', (data['flat_id'], user_id, data['user_name'], data['user_phone'], data['user_email'], 
          data['start_date'], data['end_date'], data.get('amount', 0)))
    
    booking_id = cursor.lastrowid
    db.commit()
    db.close()
    
    return jsonify({
        'success': True,
        'booking_id': booking_id,
        'message': 'Бронирование создано, ожидает оплаты'
    })

@app.route('/api/my-bookings', methods=['GET'])
def get_my_bookings():
    email = request.args.get('email')
    if not email:
        return jsonify({'error': 'Email обязателен'}), 400
    
    db = get_db()
    bookings = db.execute('''
        SELECT b.*, f.address, f.price, c.name as city_name
        FROM bookings b
        JOIN flats f ON b.flat_id = f.id
        JOIN cities c ON f.city_id = c.id
        WHERE b.user_email = ? AND b.status != 'checked_out'
        ORDER BY b.created_at DESC
    ''', (email,)).fetchall()
    db.close()
    
    return jsonify([dict(booking) for booking in bookings])

# ========== АКТИВНЫЕ АРЕНДЫ ==========
@app.route('/api/active_rentals/<email>')
def get_active_rentals(email):
    db = get_db()
    rentals = db.execute('''
        SELECT ar.*, f.address, f.price, f.photos,f.flat_number,
               b.start_date, b.end_date
        FROM active_rentals ar
        JOIN flats f ON ar.flat_id = f.id
        JOIN bookings b ON ar.booking_id = b.id
        WHERE ar.user_email = ? AND ar.status = 'active'
    ''', (email,)).fetchall()
    db.close()
    
    result = []
    for r in rentals:
        flat_dict = dict(r)
        flat_dict['photos'] = json.loads(flat_dict['photos']) if flat_dict['photos'] else []
        result.append(flat_dict)
    
    return jsonify(result)

@app.route('/api/move_in', methods=['POST'])
def move_in():
    data = request.json
    booking_id = data.get('booking_id')
    user_email = data.get('user_email')
    
    db = get_db()
    booking = db.execute('SELECT * FROM bookings WHERE id = ? AND user_email = ?', 
                         (booking_id, user_email)).fetchone()
    if not booking:
        db.close()
        return jsonify({'error': 'Бронирование не найдено'}), 404
    
    # Проверяем, есть ли уже номер квартиры. Если нет - генерируем и сохраняем.
    flat = db.execute('SELECT id, flat_number, address FROM flats WHERE id = ?', (booking['flat_id'],)).fetchone()
    flat_number = flat['flat_number']
    
    if not flat_number:
        # Генерируем номер (например, случайно от 1 до 200)
        import random
        flat_number = str(random.randint(1, 200))
        db.execute('UPDATE flats SET flat_number = ? WHERE id = ?', (flat_number, flat['id']))
        db.commit()

    db.execute('''
        INSERT INTO active_rentals (booking_id, user_email, flat_id, move_in_date, move_out_date)
        VALUES (?, ?, ?, ?, ?)
    ''', (booking_id, user_email, booking['flat_id'], booking['start_date'], booking['end_date']))
    
    db.commit()
    db.close()
    
    return jsonify({'success': True, 'message': f'✅ Заселение оформлено! Номер вашей квартиры: {flat_number}'})

# ========== ПРОФИЛЬ СОСЕДА ==========
@app.route('/api/neighbor_profile/<email>')
def get_neighbor_profile(email):
    db = get_db()
    profile = db.execute('''
        SELECT np.*, f.address as flat_address
        FROM neighbor_profiles np
        JOIN flats f ON np.flat_id = f.id
        WHERE np.user_email = ?
    ''', (email,)).fetchone()
    db.close()
    return jsonify(dict(profile) if profile else None)

@app.route('/api/neighbor_profile', methods=['POST'])
def set_neighbor_profile():
    data = request.json
    user_email = data.get('user_email')
    is_anonymous = data.get('is_anonymous', 0)
    
    db = get_db()
    
    # Ищем активную аренду пользователя, чтобы взять оттуда flat_id и flat_number
    active_rental = db.execute('''
        SELECT ar.flat_id, f.flat_number 
        FROM active_rentals ar
        JOIN flats f ON ar.flat_id = f.id
        WHERE ar.user_email = ? AND ar.status = 'active'
    ''', (user_email,)).fetchone()
    
    if not active_rental:
        db.close()
        return jsonify({'error': 'У вас нет активной аренды. Сначала заселитесь в квартиру.'}), 403

    flat_number = active_rental['flat_number']
    flat_id = active_rental['flat_id']
    
    existing = db.execute('SELECT * FROM neighbor_profiles WHERE user_email = ?', (user_email,)).fetchone()
    if existing:
        db.execute('''
            UPDATE neighbor_profiles 
            SET flat_id = ?, flat_number = ?, is_anonymous = ?
            WHERE user_email = ?
        ''', (flat_id, flat_number, is_anonymous, user_email))
    else:
        db.execute('''
            INSERT INTO neighbor_profiles (user_email, flat_id, flat_number, is_anonymous)
            VALUES (?, ?, ?, ?)
        ''', (user_email, flat_id, flat_number, is_anonymous))
    db.commit()
    db.close()
    return jsonify({'success': True, 'message': f'✅ Профиль сохранён! Ваша квартира: {flat_number}'})

# ========== КУДА СХОДИТЬ ==========
@app.route('/api/places/<int:flat_id>')
def get_places(flat_id):
    try:
        db = get_db()
        flat = db.execute('''
            SELECT f.latitude, f.longitude, c.name as city_name 
            FROM flats f 
            JOIN cities c ON f.city_id = c.id 
            WHERE f.id = ?
        ''', (flat_id,)).fetchone()
        db.close()
        
        if not flat:
            return jsonify({'error': 'Квартира не найдена'}), 404
        
        places = [
            {'id': 1, 'name': 'Центральный парк', 'description': 'Красивый парк для прогулок', 'category': 'park', 'icon': '🌳', 'distance': '500 м'},
            {'id': 2, 'name': 'Арт-кафе "Уют"', 'description': 'Отличное место для завтрака', 'category': 'cafe', 'icon': '☕', 'distance': '200 м'},
            {'id': 3, 'name': 'Главная площадь', 'description': 'Историческая площадь с фонтанами', 'category': 'attraction', 'icon': '🏛️', 'distance': '800 м'},
            {'id': 4, 'name': 'Фитнес-центр "Актив"', 'description': 'Спортивный зал, бассейн', 'category': 'sport', 'icon': '🏋️', 'distance': '1.2 км'},
            {'id': 5, 'name': 'Кинотеатр "Звездный"', 'description': 'Современный кинотеатр с IMAX', 'category': 'entertainment', 'icon': '🎬', 'distance': '1.5 км'},
            {'id': 6, 'name': 'Супермаркет "Продукты 24/7"', 'description': 'Круглосуточный супермаркет', 'category': 'shop', 'icon': '🛒', 'distance': '300 м'},
        ]
        return jsonify(places)
    except Exception as e:
        print(f"Ошибка в /api/places: {e}")
        return jsonify({'error': str(e)}), 500

# ========== ВИРТУАЛЬНЫЙ КЛЮЧ (QR-КОД) ==========
@app.route('/api/virtual_key/<int:rental_id>')
def get_virtual_key(rental_id):
    try:
        user_email = request.args.get('email')
        if not user_email:
            return jsonify({'error': 'Email обязателен'}), 400
        
        db = get_db()
        rental = db.execute('''
            SELECT * FROM active_rentals 
            WHERE id = ? AND user_email = ? AND status = 'active'
        ''', (rental_id, user_email)).fetchone()
        
        if not rental:
            db.close()
            return jsonify({'error': 'Активная аренда не найдена'}), 404
        
        key = db.execute('''
            SELECT * FROM virtual_keys 
            WHERE rental_id = ? AND is_active = 1
        ''', (rental_id,)).fetchone()
        
        if not key:
            key_data = f"{rental_id}_{user_email}_{datetime.now().isoformat()}"
            key_hash = hashlib.sha256(key_data.encode()).hexdigest()[:16]
            valid_from = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
            valid_to = (datetime.now() + timedelta(days=365)).strftime('%Y-%m-%d %H:%M:%S')
            
            db.execute('''
                INSERT INTO virtual_keys (rental_id, user_email, key_hash, valid_from, valid_to)
                VALUES (?, ?, ?, ?, ?)
            ''', (rental_id, user_email, key_hash, valid_from, valid_to))
            db.commit()
            key = db.execute('''
                SELECT * FROM virtual_keys 
                WHERE rental_id = ? AND is_active = 1
            ''', (rental_id,)).fetchone()
        
        db.close()
        
        qr_data = f"KEY:{key['key_hash']}|RENTAL:{rental_id}|EXPIRE:{key['valid_to']}"
        
        qr = qrcode.QRCode(version=2, error_correction=qrcode.constants.ERROR_CORRECT_L, box_size=10, border=2)
        qr.add_data(qr_data)
        qr.make(fit=True)
        
        img = qr.make_image(fill_color="#1E3A8A", back_color="white")
        buffer = io.BytesIO()
        img.save(buffer, format='PNG')
        img_base64 = base64.b64encode(buffer.getvalue()).decode('utf-8')
        
        db2 = get_db()
        flat = db2.execute('''
            SELECT f.address, c.name as city_name
            FROM active_rentals ar
            JOIN flats f ON ar.flat_id = f.id
            JOIN cities c ON f.city_id = c.id
            WHERE ar.id = ?
        ''', (rental_id,)).fetchone()
        db2.close()
        
        return jsonify({
            'success': True,
            'qr_code': img_base64,
            'key_hash': key['key_hash'],
            'valid_to': key['valid_to'],
            'address': flat['address'] if flat else 'Квартира',
            'city': flat['city_name'] if flat else '',
            'message': '🔄 QR-код обновляется каждые 24 часа для безопасности'
        })
    except Exception as e:
        print(f"Ошибка в /api/virtual_key: {e}")
        return jsonify({'error': str(e)}), 500

# ========== ВЫСЕЛЕНИЕ ==========
@app.route('/api/checkout_preview/<int:rental_id>')
def checkout_preview(rental_id):
    try:
        user_email = request.args.get('email')
        if not user_email:
            return jsonify({'error': 'Email обязателен'}), 400
        
        db = get_db()
        rental = db.execute('''
            SELECT ar.*, f.price as monthly_price, f.address
            FROM active_rentals ar
            JOIN flats f ON ar.flat_id = f.id
            WHERE ar.id = ? AND ar.user_email = ? AND ar.status = 'active'
        ''', (rental_id, user_email)).fetchone()
        
        if not rental:
            db.close()
            return jsonify({'error': 'Активная аренда не найдена'}), 404
        
        move_in = datetime.strptime(rental['move_in_date'], '%Y-%m-%d')
        move_out = datetime.strptime(rental['move_out_date'], '%Y-%m-%d')
        today = datetime.now().date()
        days_passed = (today - move_in.date()).days
        days_left = (move_out.date() - today).days
        daily_price = rental['monthly_price'] / 30
        
        if days_passed < 1:
            early_fee = 0
        elif days_passed < 3:
            early_fee = int(daily_price * 0.5)
        else:
            early_fee = 0
        
        refund = int(daily_price * max(0, days_left))
        total = early_fee
        
        db.close()
        
        return jsonify({
            'rental_id': rental_id,
            'address': rental['address'],
            'move_in_date': rental['move_in_date'],
            'move_out_date': rental['move_out_date'],
            'days_passed': days_passed,
            'days_left': max(0, days_left),
            'daily_price': int(daily_price),
            'early_termination_fee': early_fee,
            'refund_amount': refund,
            'total_payment': total,
            'message': '✅ Выселение возможно. Ознакомьтесь с условиями.'
        })
    except Exception as e:
        print(f"Ошибка в /api/checkout_preview: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/api/checkout', methods=['POST'])
def process_checkout():
    data = request.json
    rental_id = data.get('rental_id')
    user_email = data.get('user_email')
    checkout_date = data.get('checkout_date')
    reason = data.get('reason', '')
    confirm_keys = data.get('confirm_keys', False)
    confirm_clean = data.get('confirm_clean', False)
    
    if not all([rental_id, user_email]):
        return jsonify({'error': 'Не хватает данных'}), 400
    
    if not confirm_keys or not confirm_clean:
        return jsonify({'error': 'Подтвердите возврат ключей и уборку'}), 400
    
    db = get_db()
    rental = db.execute('''
        SELECT ar.*, f.price as monthly_price, f.address
        FROM active_rentals ar
        JOIN flats f ON ar.flat_id = f.id
        WHERE ar.id = ? AND ar.user_email = ? AND ar.status = 'active'
    ''', (rental_id, user_email)).fetchone()
    
    if not rental:
        db.close()
        return jsonify({'error': 'Активная аренда не найдена'}), 404
    
    if checkout_date == 'today':
        actual_checkout = datetime.now().strftime('%Y-%m-%d')
    else:
        actual_checkout = (datetime.now() + timedelta(days=1)).strftime('%Y-%m-%d')
    
    move_in = datetime.strptime(rental['move_in_date'], '%Y-%m-%d')
    move_out = datetime.strptime(rental['move_out_date'], '%Y-%m-%d')
    today_date = datetime.now().date()
    days_passed = (today_date - move_in.date()).days
    daily_price = rental['monthly_price'] / 30
    
    if days_passed < 1:
        early_fee = 0
    elif days_passed < 3:
        early_fee = int(daily_price * 0.5)
    else:
        early_fee = 0
    
    days_left = (move_out.date() - today_date).days
    refund = int(daily_price * max(0, days_left))
    
    db.execute('''
        UPDATE active_rentals 
        SET status = 'completed',
            actual_checkout_date = ?,
            early_termination_fee = ?,
            refund_amount = ?,
            checkout_status = 'completed'
        WHERE id = ?
    ''', (actual_checkout, early_fee, refund, rental_id))
    # Обновляем статус самого бронирования, чтобы кнопка "Заселиться" исчезла
    db.execute('''
        UPDATE bookings 
        SET status = 'checked_out' 
        WHERE id = ?
    ''', (rental['booking_id'],))
    
    # Удаляем профиль соседа, чтобы закрыть доступ к соседскому чату
    db.execute('''
        DELETE FROM neighbor_profiles 
        WHERE user_email = ?
    ''', (user_email,))
    
    db.execute('''
        UPDATE virtual_keys 
        SET is_active = 0 
        WHERE rental_id = ?
    ''', (rental_id,))
    
    db.execute('''
        INSERT INTO checkout_history (rental_id, user_email, checkout_date, reason, early_fee, refund)
        VALUES (?, ?, ?, ?, ?, ?)
    ''', (rental_id, user_email, actual_checkout, reason, early_fee, refund))
    
    db.commit()
    db.close()
    
    return jsonify({
        'success': True,
        'message': '✅ Выселение оформлено!',
        'details': {
            'address': rental['address'],
            'checkout_date': actual_checkout,
            'early_fee': early_fee,
            'refund': refund
        }
    })

# ========== УСЛУГИ ==========
@app.route('/api/services')
def get_services():
    db = get_db()
    services = db.execute('SELECT * FROM services').fetchall()
    db.close()
    return jsonify([dict(s) for s in services])

@app.route('/api/order_service', methods=['POST'])
def order_service():
    data = request.json
    rental_id = data.get('rental_id')
    service_id = data.get('service_id')
    quantity = data.get('quantity', 1)
    user_email = data.get('user_email')
    
    db = get_db()
    service = db.execute('SELECT * FROM services WHERE id = ?', (service_id,)).fetchone()
    if not service:
        db.close()
        return jsonify({'error': 'Услуга не найдена'}), 404
    
    db.execute('''
        INSERT INTO rental_services (rental_id, service_id, quantity)
        VALUES (?, ?, ?)
    ''', (rental_id, service_id, quantity))
    
    if service['price'] > 0:
        points_to_add = 10 * quantity
        user = db.execute('SELECT * FROM user_points WHERE user_email = ?', (user_email,)).fetchone()
        if user:
            new_points = user['points'] + points_to_add
            db.execute('UPDATE user_points SET points = ? WHERE user_email = ?', (new_points, user_email))
        else:
            db.execute('INSERT INTO user_points (user_email, points) VALUES (?, ?)', (user_email, points_to_add))
    
    db.commit()
    db.close()
    
    return jsonify({
        'success': True,
        'message': f'✅ Услуга "{service["name"]}" заказана!' + (f' +{points_to_add} баллов!' if service['price'] > 0 else ' (бесплатно)')
    })

# ========== ОСТАЛЬНЫЕ API ==========
@app.route('/api/create_payment', methods=['POST'])
def create_payment():
    data = request.json
    booking_id = data.get('booking_id')
    amount = data.get('amount')
    user_email = data.get('user_email')
    
    if not all([booking_id, amount, user_email]):
        return jsonify({'error': 'Не хватает данных'}), 400
    
    fake_payment_id = f"demo_{int(datetime.now().timestamp())}_{booking_id}"
    db = get_db()
    db.execute('''
        INSERT INTO payments (payment_id, booking_id, amount, status)
        VALUES (?, ?, ?, 'pending')
    ''', (fake_payment_id, booking_id, amount))
    db.commit()
    db.close()
    
    return jsonify({
        'success': True,
        'demo_mode': True,
        'payment_id': fake_payment_id,
        'message': 'ДЕМО-РЕЖИМ: Оплата не производится.'
    })

@app.route('/api/confirm_payment_demo', methods=['POST'])
def confirm_payment_demo():
    data = request.json
    booking_id = data.get('booking_id')
    payment_id = data.get('payment_id')
    
    db = get_db()
    db.execute('''
        UPDATE bookings SET payment_status = 'paid', status = 'confirmed'
        WHERE id = ?
    ''', (booking_id,))
    db.execute('''
        UPDATE payments SET status = 'paid' WHERE payment_id = ?
    ''', (payment_id,))
    db.commit()
    db.close()
    
    return jsonify({
        'success': True,
        'message': 'Бронирование подтверждено! (Демо-режим)'
    })

@app.route('/api/subscribe_push', methods=['POST'])
def subscribe_push():
    data = request.json
    user_email = data.get('user_email')
    subscription = data.get('subscription')
    
    if not user_email or not subscription:
        return jsonify({'error': 'Не хватает данных'}), 400
    
    db = get_db()
    db.execute('''
        INSERT OR REPLACE INTO push_subscriptions (user_email, subscription_json)
        VALUES (?, ?)
    ''', (user_email, json.dumps(subscription)))
    db.commit()
    db.close()
    
    return jsonify({'success': True})

@app.route('/api/add_points', methods=['POST'])
def add_points():
    data = request.json
    user_email = data.get('user_email')
    action = data.get('action')
    
    points_map = {'booking': 50, 'review': 20, 'share': 10, 'view': 1}
    points = points_map.get(action, 0)
    
    if points == 0:
        return jsonify({'error': 'Неизвестное действие'}), 400
    
    db = get_db()
    user = db.execute('SELECT * FROM user_points WHERE user_email = ?', (user_email,)).fetchone()
    
    if user:
        new_points = user['points'] + points
        level = 'Новичок'
        if new_points >= 1000: level = 'Гуру аренды'
        elif new_points >= 500: level = 'Эксперт'
        elif new_points >= 200: level = 'Продвинутый'
        db.execute('UPDATE user_points SET points = ?, level = ? WHERE user_email = ?', (new_points, level, user_email))
    else:
        db.execute('INSERT INTO user_points (user_email, points) VALUES (?, ?)', (user_email, points))
    
    db.commit()
    db.close()
    
    return jsonify({'success': True, 'points_added': points})

@app.route('/api/user_points/<email>')
def get_user_points(email):
    db = get_db()
    user = db.execute('SELECT * FROM user_points WHERE user_email = ?', (email,)).fetchone()
    achievements = db.execute('SELECT achievement_type, earned_at FROM achievements WHERE user_email = ?', (email,)).fetchall()
    db.close()
    
    if user:
        return jsonify({
            'points': user['points'],
            'level': user['level'],
            'achievements': [dict(a) for a in achievements]
        })
    return jsonify({'points': 0, 'level': 'Новичок', 'achievements': []})

@app.route('/api/earn_achievement', methods=['POST'])
def earn_achievement():
    data = request.json
    user_email = data.get('user_email')
    achievement_type = data.get('achievement_type')
    
    db = get_db()
    existing = db.execute('SELECT id FROM achievements WHERE user_email = ? AND achievement_type = ?', (user_email, achievement_type)).fetchone()
    
    if not existing:
        db.execute('INSERT INTO achievements (user_email, achievement_type) VALUES (?, ?)', (user_email, achievement_type))
        db.commit()
    db.close()
    
    return jsonify({'success': True})

@app.route('/api/shop_items')
def get_shop_items():
    db = get_db()
    items = db.execute('SELECT * FROM shop_items').fetchall()
    db.close()
    return jsonify([dict(item) for item in items])

@app.route('/api/redeem_item', methods=['POST'])
def redeem_item():
    data = request.json
    user_email = data.get('user_email')
    item_id = data.get('item_id')
    
    db = get_db()
    user = db.execute('SELECT points FROM user_points WHERE user_email = ?', (user_email,)).fetchone()
    item = db.execute('SELECT * FROM shop_items WHERE id = ?', (item_id,)).fetchone()
    
    if not user or user['points'] < item['points_cost']:
        db.close()
        return jsonify({'error': 'Недостаточно баллов'}), 400
    
    new_points = user['points'] - item['points_cost']
    db.execute('UPDATE user_points SET points = ? WHERE user_email = ?', (new_points, user_email))
    db.commit()
    db.close()
    
    return jsonify({'success': True, 'message': f'Вы получили {item["name"]}!', 'remaining_points': new_points})

@app.route('/api/district_rating/<int:flat_id>')
def get_district_rating(flat_id):
    db = get_db()
    flat = db.execute('''
        SELECT f.address, c.name as city_name 
        FROM flats f 
        JOIN cities c ON f.city_id = c.id 
        WHERE f.id = ?
    ''', (flat_id,)).fetchone()
    db.close()
    
    if not flat:
        return jsonify({'error': 'Квартира не найдена'}), 404
    
    seed_value = hash(flat['address']) % 1000
    random.seed(seed_value)
    
    metro_score = random.randint(0, 2)
    schools_score = random.randint(0, 2)
    parks_score = random.randint(0, 2)
    shops_score = random.randint(0, 2)
    
    total_score = metro_score + schools_score + parks_score + shops_score
    stars = round(total_score / 2)
    
    return jsonify({
        'metro': metro_score,
        'schools': schools_score,
        'parks': parks_score,
        'shops': shops_score,
        'total_stars': stars,
        'max_stars': 4
    })

@app.route('/api/subscribe_price', methods=['POST'])
def subscribe_price():
    data = request.json
    user_email = data.get('user_email')
    flat_id = data.get('flat_id')
    target_price = data.get('target_price')
    
    if not all([user_email, flat_id, target_price]):
        return jsonify({'error': 'Не хватает данных'}), 400
    
    db = get_db()
    existing = db.execute('''
        SELECT id FROM price_subscriptions 
        WHERE user_email = ? AND flat_id = ?
    ''', (user_email, flat_id)).fetchone()
    
    if existing:
        db.close()
        return jsonify({'error': 'Вы уже подписаны на эту квартиру'}), 409
    
    db.execute('''
        INSERT INTO price_subscriptions (user_email, flat_id, target_price)
        VALUES (?, ?, ?)
    ''', (user_email, flat_id, target_price))
    db.commit()
    db.close()
    
    return jsonify({'success': True, 'message': 'Вы подписаны на уведомление о снижении цены'})

@app.route('/api/compare', methods=['POST'])
def compare_flats():
    data = request.json
    flat_ids = data.get('ids', [])
    
    if len(flat_ids) < 2:
        return jsonify({'error': 'Выберите минимум 2 квартиры'}), 400
    if len(flat_ids) > 3:
        return jsonify({'error': 'Можно сравнить не более 3 квартир'}), 400
    
    db = get_db()
    placeholders = ','.join(['?'] * len(flat_ids))
    flats = db.execute(f'''
        SELECT f.*, c.name as city_name 
        FROM flats f
        JOIN cities c ON f.city_id = c.id
        WHERE f.id IN ({placeholders})
    ''', flat_ids).fetchall()
    db.close()
    
    result = []
    for flat in flats:
        flat_dict = dict(flat)
        flat_dict['photos'] = json.loads(flat_dict['photos']) if flat_dict['photos'] else []
        flat_dict['amenities'] = json.loads(flat_dict['amenities']) if flat_dict['amenities'] else []
        result.append(flat_dict)
    
    return jsonify(result)

@app.route('/api/recommendations/<int:flat_id>')
def get_recommendations(flat_id):
    db = get_db()
    current = db.execute('SELECT * FROM flats WHERE id = ?', (flat_id,)).fetchone()
    if not current:
        db.close()
        return jsonify({'error': 'Квартира не найдена'}), 404
    
    price_min = int(current['price'] * 0.8)
    price_max = int(current['price'] * 1.2)
    
    recommendations = db.execute('''
        SELECT f.*, c.name as city_name
        FROM flats f
        JOIN cities c ON f.city_id = c.id
        WHERE f.id != ?
        AND f.price BETWEEN ? AND ?
        AND f.rooms = ?
        AND f.city_id = ?
        LIMIT 4
    ''', (flat_id, price_min, price_max, current['rooms'], current['city_id'])).fetchall()
    db.close()
    
    result = []
    for flat in recommendations:
        flat_dict = dict(flat)
        flat_dict['photos'] = json.loads(flat_dict['photos']) if flat_dict['photos'] else []
        flat_dict['amenities'] = json.loads(flat_dict['amenities']) if flat_dict['amenities'] else []
        result.append(flat_dict)
    
    return jsonify(result)

@app.route('/api/best_dates/<int:flat_id>')
def get_best_dates(flat_id):
    db = get_db()
    bookings = db.execute('''
        SELECT start_date, end_date FROM bookings 
        WHERE flat_id = ? AND status = 'confirmed'
    ''', (flat_id,)).fetchall()
    db.close()
    
    today = datetime.now()
    recommendations = []
    booked_dates = set()
    
    for b in bookings:
        start = datetime.strptime(b['start_date'], '%Y-%m-%d')
        end = datetime.strptime(b['end_date'], '%Y-%m-%d')
        delta = end - start
        for i in range(delta.days + 1):
            booked_dates.add((start + timedelta(days=i)).strftime('%Y-%m-%d'))
    
    for i in range(1, 30):
        check_date = today + timedelta(days=i)
        if check_date.weekday() in [5, 6]:
            date_str = check_date.strftime('%Y-%m-%d')
            if date_str not in booked_dates:
                recommendations.append(date_str)
                if len(recommendations) >= 3:
                    break
    
    return jsonify({
        'recommendations': recommendations,
        'message': 'Рекомендуемые выходные для заезда'
    })

# ========== ЧАТ (WebSockets) ==========
@socketio.on('join')
def handle_join(data):
    room = data.get('room', 'general')
    user_name = data.get('user_name', 'Аноним')
    user_email = data.get('user_email', '')
    join_room(room)

    # Отправка истории ТОЛЬКО из этой комнаты
    db = get_db()
    messages = db.execute('''
        SELECT user_name, message, created_at FROM chat_messages 
        WHERE room = ? ORDER BY created_at ASC LIMIT 50
    ''', (room,)).fetchall()
    db.close()

    for msg in messages:
        emit('message', {
            'user': msg['user_name'],
            'text': msg['message'],
            'time': msg['created_at']
        }, to=request.sid)

    # Уведомление о присоединении — только для соседского чата
    if room.startswith('neighborhood_'):
        emit('user_joined', {'user': user_name}, to=room)

@socketio.on('join_neighborhood')
def handle_join_neighborhood(data):
    user_email = data.get('user_email')
    user_name = data.get('user_name', 'Аноним')
    
    db = get_db()
    profile = db.execute('''
        SELECT np.*, f.address 
        FROM neighbor_profiles np
        JOIN flats f ON np.flat_id = f.id
        WHERE np.user_email = ?
    ''', (user_email,)).fetchone()
    db.close()
    
    if profile:
        neighborhood_room = f"neighborhood_{hash(profile['address']) % 1000000}"
        join_room(neighborhood_room)
        display_name = "Гость" if profile['is_anonymous'] else f"Кв. {profile['flat_number']}"
        
        db2 = get_db()
        messages = db2.execute('''
            SELECT user_name, message, created_at FROM chat_messages 
            WHERE room = ? ORDER BY created_at ASC LIMIT 50
        ''', (neighborhood_room,)).fetchall()
        db2.close()
        
        for msg in messages:
            emit('neighbor_message', {
                'user': msg['user_name'],
                'text': msg['message'],
                'time': msg['created_at']
            }, to=request.sid)
        
        emit('neighbor_joined', {'user': display_name}, to=neighborhood_room)
        return {'room': neighborhood_room, 'display_name': display_name}
    
    return {'error': 'Сначала укажите свою квартиру в профиле'}

@socketio.on('send_message')
def handle_send_message(data):
    room = data.get('room', 'general')
    user_name = data.get('user_name', 'Аноним')
    user_email = data.get('user_email', '')
    message = data.get('message', '')

    if not message.strip():
        return

    db = get_db()
    db.execute('''
        INSERT INTO chat_messages (room, user_name, user_email, message)
        VALUES (?, ?, ?, ?)
    ''', (room, user_name, user_email, message))
    db.commit()
    db.close()

    # Определяем, какое событие отправлять: для соседей или для поддержки
    if room.startswith('neighborhood_'):
        emit('neighbor_message', {
            'user': user_name,
            'text': message,
            'time': datetime.now().strftime('%H:%M')
        }, to=room)
    else:
        emit('message', {
            'user': user_name,
            'text': message,
            'time': datetime.now().strftime('%H:%M')
        }, to=room)
if __name__ == '__main__':
    # init_db()  # Временно отключено, чтобы не перезаписывать базу
    port = int(os.environ.get('PORT', 8080))
    socketio.run(app, debug=False, host='0.0.0.0', port=port, allow_unsafe_werkzeug=True)
