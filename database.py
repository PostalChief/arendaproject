import sqlite3
import json
from datetime import datetime

DB_NAME = 'rental.db'

def get_db():
    conn = sqlite3.connect(DB_NAME)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    conn = get_db()
    cursor = conn.cursor()
    
    # ===== ТАБЛИЦА ПОЛЬЗОВАТЕЛЕЙ =====
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            phone TEXT NOT NULL,
            email TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    
    # ===== ТАБЛИЦА ГОРОДОВ =====
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS cities (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            latitude REAL,
            longitude REAL
        )
    ''')
    
    # ===== ТАБЛИЦА КВАРТИР =====
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS flats (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            city_id INTEGER NOT NULL,
            address TEXT NOT NULL,
            latitude REAL,
            longitude REAL,
            price INTEGER NOT NULL,
            rooms INTEGER DEFAULT 1,
            square INTEGER,
            category TEXT DEFAULT 'Эконом',
            has_parking INTEGER DEFAULT 0,
            parking_price INTEGER DEFAULT 0,
            description TEXT,
            photos TEXT,
            amenities TEXT,
            FOREIGN KEY (city_id) REFERENCES cities (id)
        )
    ''')
    
    # ===== ТАБЛИЦА БРОНИРОВАНИЙ =====
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS bookings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            flat_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            user_name TEXT NOT NULL,
            user_phone TEXT NOT NULL,
            user_email TEXT NOT NULL,
            start_date TEXT NOT NULL,
            end_date TEXT NOT NULL,
            status TEXT DEFAULT 'pending',
            payment_status TEXT DEFAULT 'pending',
            payment_id TEXT,
            total_amount INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (flat_id) REFERENCES flats (id)
        )
    ''')
    
    # ===== ТАБЛИЦА АКТИВНЫХ АРЕНД =====
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS active_rentals (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            booking_id INTEGER NOT NULL,
            user_email TEXT NOT NULL,
            flat_id INTEGER NOT NULL,
            move_in_date TEXT NOT NULL,
            move_out_date TEXT NOT NULL,
            status TEXT DEFAULT 'active',
            actual_checkout_date TEXT,
            early_termination_fee INTEGER DEFAULT 0,
            refund_amount INTEGER DEFAULT 0,
            checkout_status TEXT DEFAULT 'active',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (booking_id) REFERENCES bookings (id),
            FOREIGN KEY (flat_id) REFERENCES flats (id)
        )
    ''')
    
    # ===== ТАБЛИЦА ВИРТУАЛЬНЫХ КЛЮЧЕЙ =====
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS virtual_keys (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            rental_id INTEGER NOT NULL,
            user_email TEXT NOT NULL,
            key_hash TEXT NOT NULL UNIQUE,
            valid_from TEXT NOT NULL,
            valid_to TEXT NOT NULL,
            is_active INTEGER DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (rental_id) REFERENCES active_rentals (id)
        )
    ''')
    
    # ===== ТАБЛИЦА ВЫСЕЛЕНИЙ =====
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS checkout_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            rental_id INTEGER NOT NULL,
            user_email TEXT NOT NULL,
            checkout_date TEXT NOT NULL,
            reason TEXT,
            early_fee INTEGER DEFAULT 0,
            refund INTEGER DEFAULT 0,
            final_amount INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (rental_id) REFERENCES active_rentals (id)
        )
    ''')
    
    # ===== ТАБЛИЦА ПРОФИЛЕЙ ДЛЯ ЧАТА =====
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS neighbor_profiles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_email TEXT NOT NULL,
            flat_id INTEGER NOT NULL,
            flat_number TEXT NOT NULL,
            is_anonymous INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (flat_id) REFERENCES flats (id)
        )
    ''')
    
    # ===== ТАБЛИЦА УСЛУГ =====
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS services (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            description TEXT,
            price INTEGER NOT NULL,
            category TEXT DEFAULT 'cleaning'
        )
    ''')
    
    # ===== ТАБЛИЦА ЗАКАЗОВ УСЛУГ =====
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS rental_services (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            rental_id INTEGER NOT NULL,
            service_id INTEGER NOT NULL,
            quantity INTEGER DEFAULT 1,
            status TEXT DEFAULT 'pending',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (rental_id) REFERENCES active_rentals (id),
            FOREIGN KEY (service_id) REFERENCES services (id)
        )
    ''')
    
    # ===== ТАБЛИЦА ПОДПИСОК НА ЦЕНУ =====
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS price_subscriptions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_email TEXT NOT NULL,
            flat_id INTEGER NOT NULL,
            target_price INTEGER NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (flat_id) REFERENCES flats (id)
        )
    ''')
    
    # ===== ТАБЛИЦА БАЛЛОВ =====
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS user_points (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_email TEXT NOT NULL UNIQUE,
            points INTEGER DEFAULT 0,
            level TEXT DEFAULT 'Новичок'
        )
    ''')
    
    # ===== ТАБЛИЦА ДОСТИЖЕНИЙ =====
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS achievements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_email TEXT NOT NULL,
            achievement_type TEXT NOT NULL,
            earned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    
    # ===== ТАБЛИЦА МАГАЗИНА =====
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS shop_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            description TEXT,
            points_cost INTEGER NOT NULL,
            type TEXT DEFAULT 'souvenir',
            discount_value INTEGER DEFAULT 0
        )
    ''')
    
    # ===== ТАБЛИЦА ПЛАТЕЖЕЙ =====
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS payments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            payment_id TEXT NOT NULL UNIQUE,
            booking_id INTEGER,
            amount INTEGER NOT NULL,
            status TEXT DEFAULT 'pending',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    
    # ===== ТАБЛИЦА PUSH-ПОДПИСОК =====
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS push_subscriptions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_email TEXT NOT NULL,
            subscription_json TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    
    # ===== ТАБЛИЦЫ ДЛЯ ЧАТА =====
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS chat_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            room TEXT NOT NULL,
            user_name TEXT NOT NULL,
            user_email TEXT NOT NULL,
            message TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS chat_rooms (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            room_name TEXT NOT NULL UNIQUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    
    # ===== ЗАПОЛНЕНИЕ ГОРОДОВ =====
    cursor.execute("SELECT COUNT(*) FROM cities")
    if cursor.fetchone()[0] == 0:
        cities = [
            ('Москва', 55.751244, 37.618423),
            ('Санкт-Петербург', 59.934280, 30.335099),
            ('Екатеринбург', 56.838926, 60.605703),
            ('Казань', 55.830430, 49.066080)
        ]
        for city in cities:
            cursor.execute("INSERT INTO cities (name, latitude, longitude) VALUES (?, ?, ?)", (city[0], city[1], city[2]))
    
    # ===== ЗАПОЛНЕНИЕ КВАРТИР =====
    cursor.execute("SELECT COUNT(*) FROM flats")
    if cursor.fetchone()[0] == 0:
        test_flats = [
            (1, 'ул. Тверская, 15', 55.7658, 37.6056, 45000, 2, 55, 'Эконом', 1, 5000, 'Уютная квартира в центре', '["/static/img/flat1.jpg"]', '["Wi-Fi", "Мебель", "Техника"]'),
            (1, 'ул. Арбат, 10', 55.7500, 37.5900, 52000, 3, 70, 'Эконом', 0, 0, 'Просторная квартира', '["/static/img/flat2.jpg"]', '["Wi-Fi", "Телевизор", "Мебель"]'),
            (1, 'Кутузовский пр., 30', 55.7400, 37.5300, 150000, 3, 120, 'Люкс', 1, 7000, 'Премиальная квартира', '["/static/img/flat3.jpg"]', '["Wi-Fi", "Телевизор", "Кондиционер", "Мебель", "Техника", "Джакузи"]'),
            (1, 'ул. Остоженка, 5', 55.7450, 37.6000, 180000, 4, 150, 'Люкс', 1, 8000, 'Элитная квартира', '["/static/img/flat4.jpg"]', '["Wi-Fi", "Телевизор", "Кондиционер", "Мебель", "Техника", "Сауна"]'),
            (1, 'Садовое кольцо, 8', 55.7600, 37.6200, 300000, 4, 200, 'Делюкс', 0, 0, 'Пентхаус', '["/static/img/flat5.jpg"]', '["Wi-Fi", "Телевизор", "Кондиционер", "Мебель", "Техника", "Джакузи", "Кинотеатр"]'),
            (2, 'Невский пр., 25', 59.9343, 30.3351, 38000, 1, 42, 'Эконом', 0, 0, 'Студия в центре', '["/static/img/flat6.jpg"]', '["Wi-Fi", "Мебель", "Техника"]'),
            (2, 'ул. Восстания, 12', 59.9300, 30.3600, 42000, 2, 55, 'Эконом', 1, 4500, 'Уютная квартира', '["/static/img/flat7.jpg"]', '["Wi-Fi", "Мебель", "Техника"]'),
            (2, 'Васильевский остров, 15', 59.9410, 30.2750, 120000, 3, 100, 'Люкс', 1, 6500, 'Вид на Неву', '["/static/img/flat8.jpg"]', '["Wi-Fi", "Телевизор", "Кондиционер", "Мебель", "Техника"]'),
            (2, 'наб. реки Фонтанки, 30', 59.9400, 30.3400, 130000, 3, 110, 'Люкс', 0, 0, 'Вид на Фонтанку', '["/static/img/flat9.jpg"]', '["Wi-Fi", "Телевизор", "Кондиционер", "Мебель", "Техника", "Джакузи"]'),
            (2, 'Каменный остров, 10', 59.9800, 30.3000, 250000, 4, 180, 'Делюкс', 1, 10000, 'Элитный особняк', '["/static/img/flat10.jpg"]', '["Wi-Fi", "Телевизор", "Кондиционер", "Мебель", "Техника", "Джакузи", "Кинотеатр"]'),
            (3, 'ул. Малышева, 50', 56.8389, 60.6057, 35000, 2, 60, 'Эконом', 0, 0, 'Квартира в новострое', '["/static/img/flat11.jpg"]', '["Wi-Fi", "Телевизор", "Мебель"]'),
            (3, 'пр. Ленина, 20', 56.8300, 60.6100, 40000, 2, 65, 'Эконом', 1, 4000, 'Светлая квартира', '["/static/img/flat12.jpg"]', '["Wi-Fi", "Мебель", "Техника"]'),
            (3, 'ул. 8 Марта, 25', 56.8300, 60.6200, 110000, 3, 110, 'Люкс', 1, 6000, 'Дизайнерский ремонт', '["/static/img/flat13.jpg"]', '["Wi-Fi", "Телевизор", "Кондиционер", "Мебель", "Техника", "Джакузи"]'),
            (3, 'ул. Шарташская, 10', 56.8500, 60.6400, 95000, 3, 95, 'Люкс', 0, 0, 'Вид на парк', '["/static/img/flat14.jpg"]', '["Wi-Fi", "Телевизор", "Кондиционер", "Мебель", "Техника"]'),
            (3, 'пр. Космонавтов, 150', 56.8400, 60.5900, 200000, 4, 160, 'Делюкс', 1, 9000, 'Элитный комплекс', '["/static/img/flat15.jpg"]', '["Wi-Fi", "Телевизор", "Кондиционер", "Мебель", "Техника", "Джакузи", "Кинотеатр"]'),
            (4, 'ул. Баумана, 20', 55.7950, 49.1150, 32000, 1, 40, 'Эконом', 0, 0, 'Уютная квартира', '["/static/img/flat16.jpg"]', '["Wi-Fi", "Мебель"]'),
            (4, 'ул. Кремлёвская, 8', 55.8000, 49.1000, 38000, 2, 52, 'Эконом', 1, 3500, 'Рядом с Кремлём', '["/static/img/flat17.jpg"]', '["Wi-Fi", "Телевизор", "Мебель"]'),
            (4, 'пр. Победы, 25', 55.7900, 49.1400, 90000, 3, 90, 'Люкс', 1, 5500, 'Современный ЖК', '["/static/img/flat18.jpg"]', '["Wi-Fi", "Телевизор", "Кондиционер", "Мебель", "Техника"]'),
            (4, 'ул. Чистопольская, 15', 55.8100, 49.0800, 105000, 3, 100, 'Люкс', 0, 0, 'Вид на Волгу', '["/static/img/flat19.jpg"]', '["Wi-Fi", "Телевизор", "Кондиционер", "Мебель", "Техника", "Джакузи"]'),
            (4, 'пр. Ямашева, 100', 55.8100, 49.2000, 180000, 3, 130, 'Делюкс', 1, 8500, 'Элитный комплекс', '["/static/img/flat20.jpg"]', '["Wi-Fi", "Телевизор", "Кондиционер", "Мебель", "Техника", "Джакузи", "Кинотеатр"]'),
        ]
        for flat in test_flats:
            cursor.execute('''
                INSERT INTO flats (city_id, address, latitude, longitude, price, rooms, square, category, has_parking, parking_price, description, photos, amenities)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ''', flat)
    
    # ===== УСЛУГИ =====
    cursor.execute("SELECT COUNT(*) FROM services")
    if cursor.fetchone()[0] == 0:
        services = [
            ('🧹 Уборка', 'Генеральная уборка квартиры', 1500, 'cleaning'),
            ('🍕 Еда в номер', 'Горячий обед или ужин', 800, 'food'),
            ('🚖 Такси', 'Заказ такси в любое время', 500, 'transport'),
            ('👕 Прачечная', 'Стирка и глажка белья', 1200, 'cleaning'),
            ('🛒 Продукты', 'Доставка продуктов по списку', 1000, 'food'),
            ('👔 Консьерж', 'Помощь консьержа 24/7: билеты, бронирование, рекомендации', 0, 'concierge'),
        ]
        for s in services:
            cursor.execute('INSERT INTO services (name, description, price, category) VALUES (?, ?, ?, ?)', s)
    
    # ===== МАГАЗИН =====
    cursor.execute("SELECT COUNT(*) FROM shop_items")
    if cursor.fetchone()[0] == 0:
        shop_items = [
            ('Магнит "Аренда"', 'Магнит на холодильник', 100, 'souvenir', 0),
            ('Кружка "Я арендатор"', 'Керамическая кружка', 250, 'souvenir', 0),
            ('Футболка "Rental Hero"', 'Футболка с логотипом', 500, 'souvenir', 0),
            ('Скидка 5%', 'Скидка на аренду 5%', 300, 'discount', 5),
            ('Скидка 10%', 'Скидка на аренду 10%', 550, 'discount', 10),
            ('Скидка 15%', 'Скидка на аренду 15%', 800, 'discount', 15),
        ]
        for item in shop_items:
            cursor.execute('''
                INSERT INTO shop_items (name, description, points_cost, type, discount_value)
                VALUES (?, ?, ?, ?, ?)
            ''', item)
    
    conn.commit()
    conn.close()
    print("🎉 База данных инициализирована со всеми функциями!")

if __name__ == '__main__':
    init_db()