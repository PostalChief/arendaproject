// ============================================================
// ГЛОБАЛЬНЫЕ ПЕРЕМЕННЫЕ
// ============================================================
let currentFlats = [];
let currentCategory = 'all';
let currentParkingFilter = false;
let currentUserEmail = null;
let map = null;
let markers = [];
let socket = null;
let currentBookingData = null;
let compareList = [];
let neighborRoom = null;
let neighborDisplayName = '';
let currentRentalId = null;

// ============================================================
// ИНИЦИАЛИЗАЦИЯ ПРИЛОЖЕНИЯ
// ============================================================
document.addEventListener('DOMContentLoaded', async () => {
    try {
        await loadStats();
        await loadCities();
        await loadFlats();
        setupEventListeners();
        setupProfileButton();
        setupPointsOnBooking();
        setupTabs();
        initMap();
        initChat();
        initPushNotifications();
    } catch (error) {
        console.error('Ошибка инициализации:', error);
    }
    
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('/static/js/sw.js')
            .then(reg => console.log('[SW] Зарегистрирован:', reg))
            .catch(err => console.log('[SW] Ошибка регистрации:', err));
    }
    
    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);
    updateOnlineStatus();
});

// ============================================================
// ЗАГРУЗКА СТАТИСТИКИ
// ============================================================
async function loadStats() {
    try {
        const response = await fetch('/api/stats');
        const stats = await response.json();
        
        if (document.getElementById('flatCount')) {
            document.getElementById('flatCount').textContent = stats.flats_count;
        }
        if (document.getElementById('cityCount')) {
            document.getElementById('cityCount').textContent = stats.cities_count;
        }
        console.log('📊 Статистика загружена:', stats);
    } catch (error) {
        console.error('Ошибка загрузки глобальной статистики:', error);
    }
}

// ============================================================
// ЗАГРУЗКА ГОРОДОВ
// ============================================================
async function loadCities() {
    try {
        const response = await fetch('/api/cities');
        const cities = await response.json();
        const select = document.getElementById('citySelect');
        select.innerHTML = '';
        for (const city of cities) {
            const option = document.createElement('option');
            option.value = city.id;
            option.textContent = city.name;
            select.appendChild(option);
        }
        document.getElementById('cityCount').textContent = cities.length;
        
        if (cities.length > 0) {
            await loadFlats(cities[0].id);
            if (map) updateMap(cities);
        }
    } catch (error) {
        console.error('Ошибка загрузки городов:', error);
        showOfflineData();
    }
}

// ============================================================
// ЗАГРУЗКА КВАРТИР
// ============================================================
async function loadFlats(cityId = null) {
    const flatsContainer = document.getElementById('flatsList');
    flatsContainer.innerHTML = '<div class="loading">Загрузка квартир...</div>';
    
    try {
        const citySelect = document.getElementById('citySelect');
        const params = new URLSearchParams();
        
        if (cityId) {
            params.append('city_id', cityId);
        } else if (citySelect && citySelect.value) {
            params.append('city_id', citySelect.value);
        }
        
        if (currentParkingFilter) {
            params.append('has_parking', 'true');
        }
        
        const url = '/api/flats?' + params.toString();
        const response = await fetch(url);
        const allFlats = await response.json();
        
        if (allFlats.length === 0) {
            flatsContainer.innerHTML = '<div class="loading">Нет квартир в выбранном городе</div>';
            return;
        }
        
        if (currentCategory !== 'all') {
            currentFlats = allFlats.filter(flat => flat.category === currentCategory);
        } else {
            currentFlats = allFlats;
        }
        
        if (currentFlats.length === 0) {
            flatsContainer.innerHTML = '<div class="loading">Нет квартир выбранной категории в этом городе</div>';
            return;
        }
        
        renderFlats(currentFlats);
        saveFlatsToOffline(currentFlats);
        if (map) {
            updateMapMarkers(currentFlats);
        }
        
    } catch (error) {
        console.error('Ошибка загрузки квартир:', error);
        await showOfflineData();
    }
}

// ============================================================
// ОТОБРАЖЕНИЕ КВАРТИР
// ============================================================
function renderFlats(flats) {
    const container = document.getElementById('flatsList');
    container.innerHTML = '';
    
    for (const flat of flats) {
        const card = document.createElement('div');
        card.className = 'flat-card';
        card.dataset.id = flat.id;
        
        let categoryClass = 'econom';
        if (flat.category === 'Люкс') categoryClass = 'lux';
        if (flat.category === 'Делюкс') categoryClass = 'deluxe';
        
        let photoThumb = '🏠';
        if (flat.photos && flat.photos.length > 0 && flat.photos[0]) {
            photoThumb = `<img src="${flat.photos[0]}" alt="Фото" style="width:100%; height:200px; object-fit:cover;">`;
        }
        
        let parkingHtml = '';
        if (flat.has_parking) {
            parkingHtml = `<div class="flat-parking has">🅿️ Парковка: ${flat.parking_price.toLocaleString()} ₽/мес</div>`;
        } else {
            parkingHtml = `<div class="flat-parking no">🅿️ Без парковки</div>`;
        }
        
        const isChecked = compareList.includes(flat.id) ? 'checked' : '';
        
        card.innerHTML = `
            <div class="flat-image" onclick="showFlatDetails(${flat.id})">${photoThumb}</div>
            <div class="flat-info">
                <div style="display:flex; align-items:center; gap:8px; margin-bottom:6px;">
                    <input type="checkbox" class="compare-checkbox" data-id="${flat.id}" ${isChecked} 
                           onclick="event.stopPropagation(); toggleCompare(${flat.id})">
                    <label style="font-size:0.75rem; color:#6b7280; cursor:pointer;" 
                           onclick="event.stopPropagation(); toggleCompare(${flat.id})">Сравнить</label>
                </div>
                <div class="flat-address" onclick="showFlatDetails(${flat.id})">${flat.address}</div>
                <div class="flat-price" onclick="showFlatDetails(${flat.id})">${flat.price.toLocaleString()} ₽ <span>/ месяц</span></div>
                <div class="flat-rooms" onclick="showFlatDetails(${flat.id})">${flat.rooms} комн. • ${flat.square} м²</div>
                <div class="flat-city" onclick="showFlatDetails(${flat.id})">📍 ${flat.city_name}</div>
                ${parkingHtml}
                <div class="flat-category ${categoryClass}" onclick="showFlatDetails(${flat.id})">${flat.category}</div>
            </div>
        `;
        container.appendChild(card);
    }
    
    updateCompareButton();
}

// ============================================================
// ОБРАБОТЧИКИ СОБЫТИЙ
// ============================================================
function setupEventListeners() {
    document.querySelectorAll('.close, .close-profile, .close-payment, .close-checkout, .close-services, .close-neighbor-chat').forEach(btn => {
        btn.onclick = () => {
            document.getElementById('flatModal').style.display = 'none';
            document.getElementById('bookingModal').style.display = 'none';
            document.getElementById('paymentModal').style.display = 'none';
            document.getElementById('profileModal').style.display = 'none';
            document.getElementById('compareModal').style.display = 'none';
            document.getElementById('checkoutModal').style.display = 'none';
            document.getElementById('servicesModal').style.display = 'none';
            document.getElementById('qrModal').style.display = 'none';
            document.getElementById('neighborChatModal').style.display = 'none';
        };
    });
    
    window.addEventListener('click', (event) => {
        const modals = ['flatModal', 'bookingModal', 'paymentModal', 'profileModal', 'compareModal', 'checkoutModal', 'servicesModal', 'qrModal', 'neighborChatModal'];
        modals.forEach(id => {
            const modal = document.getElementById(id);
            if (modal && event.target === modal) {
                modal.style.display = 'none';
            }
        });
    });
    
    const bookButton = document.getElementById('bookButton');
    if (bookButton) {
        bookButton.onclick = () => {
            document.getElementById('flatModal').style.display = 'none';
            document.getElementById('bookingModal').style.display = 'block';
        };
    }
    
    const categoryBtns = document.querySelectorAll('.category-btn');
    categoryBtns.forEach(btn => {
        btn.onclick = () => {
            categoryBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentCategory = btn.getAttribute('data-category');
            loadFlats();
        };
    });
    
    const citySelect = document.getElementById('citySelect');
    if (citySelect) {
        citySelect.onchange = () => {
            loadFlats();
        };
    }
    
    const parkingFilter = document.getElementById('parkingFilter');
    if (parkingFilter) {
        parkingFilter.addEventListener('change', function() {
            currentParkingFilter = this.checked;
            loadFlats();
        });
    }
}

// ============================================================
// ВКЛАДКИ
// ============================================================
function setupTabs() {
    const tabs = document.querySelectorAll('.tab-btn');
    tabs.forEach(btn => {
        btn.onclick = () => {
            const tabId = btn.getAttribute('data-tab');
            tabs.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            document.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));
            document.getElementById(`tab-${tabId}`).classList.add('active');
            
            if (tabId === 'map' && map) {
                setTimeout(() => map.invalidateSize(), 100);
            }
        };
    });
}

// ============================================================
// КАРТА (LEAFLET)
// ============================================================
function initMap() {
    try {
        const mapContainer = document.getElementById('map');
        if (!mapContainer) return;
        map = L.map('map').setView([55.751244, 37.618423], 10);
        L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', { 
            maxZoom 19,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        }).addTo(map);
    } catch (error) {
        console.error('Ошибка инициализации карты:', error);
    }
}

function updateMap(cities) {
    if (!map) return;
    map.setView([55.751244, 37.618423], 10);
}

function updateMapMarkers(flats) {
    if (!map) return;
    markers.forEach(marker => map.removeLayer(marker));
    markers = [];
    
    for (const flat of flats) {
        if (flat.latitude && flat.longitude) {
            try {
                const marker = L.marker([flat.latitude, flat.longitude]).addTo(map);
                marker.bindPopup(`
                    <b>${flat.address}</b><br>
                    ${flat.price.toLocaleString()} ₽/мес<br>
                    ${flat.has_parking ? '🅿️ Парковка: ' + flat.parking_price.toLocaleString() + ' ₽/мес' : '🅿️ Без парковки'}<br>
                    <button onclick="showFlatDetails(${flat.id})">Подробнее</button>
                `);
                markers.push(marker);
            } catch (error) {
                console.error('Ошибка создания маркера:', error);
            }
        }
    }
}

// ============================================================
// ЧАТ (WEBSOCKET)
// ============================================================
function initChat() {
    try {
        socket = io();
        
        socket.on('message', (data) => {
            const messagesDiv = document.getElementById('chatMessages');
            if (!messagesDiv) return;
            messagesDiv.innerHTML += `
                <div class="chat-message">
                    <div>
                        <span class="user">${data.user}</span>
                        <span class="time">${data.time || new Date().toLocaleTimeString()}</span>
                    </div>
                    <div class="text">${data.text}</div>
                </div>
            `;
            messagesDiv.scrollTop = messagesDiv.scrollHeight;
        });
        
        socket.on('user_joined', (data) => {
            const messagesDiv = document.getElementById('chatMessages');
            if (!messagesDiv) return;
            messagesDiv.innerHTML += `<div style="color: #6b7280; font-size: 0.8rem; text-align: center; margin: 8px;">✨ ${data.user} присоединился к чату</div>`;
        });
        
        socket.on('user_left', (data) => {
            const messagesDiv = document.getElementById('chatMessages');
            if (!messagesDiv) return;
            messagesDiv.innerHTML += `<div style="color: #6b7280; font-size: 0.8rem; text-align: center; margin: 8px;">👋 ${data.user} покинул чат</div>`;
        });
        
        socket.on('neighbor_message', (data) => {
            const messagesDiv = document.getElementById('neighborMessages');
            if (!messagesDiv) return;
            messagesDiv.innerHTML += `
                <div class="chat-message">
                    <div>
                        <span class="user">${data.user}</span>
                        <span class="time">${data.time || new Date().toLocaleTimeString()}</span>
                    </div>
                    <div class="text">${data.text}</div>
                </div>
            `;
            messagesDiv.scrollTop = messagesDiv.scrollHeight;
        });
        
        socket.on('neighbor_joined', (data) => {
            const messagesDiv = document.getElementById('neighborMessages');
            if (!messagesDiv) return;
            messagesDiv.innerHTML += `<div style="color: #6b7280; font-size: 0.8rem; text-align: center; margin: 8px;">🏘️ ${data.user} присоединился к чату ЖК</div>`;
        });
        
        const userName = localStorage.getItem('chatUserName') || 'Гость';
        const userEmail = currentUserEmail || 'guest@example.com';
        socket.emit('join', { room: 'general', user_name: userName, user_email: userEmail });
        localStorage.setItem('chatUserName', userName);
        
        if (currentUserEmail) {
            loadNeighborProfile();
        }
    } catch (error) {
        console.error('Ошибка инициализации чата:', error);
    }
}

function sendChatMessage() {
    const input = document.getElementById('chatInput');
    const message = input.value.trim();
    if (!message || !socket) return;
    
    const userName = localStorage.getItem('chatUserName') || 'Гость';
    socket.emit('send_message', {
        room: 'general',
        user_name: userName,
        user_email: currentUserEmail || 'guest@example.com',
        message: message
    });
    input.value = '';
}

function sendNeighborMessage() {
    const input = document.getElementById('neighborChatInput');
    if (!input) {
        console.error('Поле ввода не найдено');
        return;
    }
    
    const message = input.value.trim();
    if (!message) {
        console.log('Сообщение пустое');
        return;
    }
    
    if (!socket) {
        console.error('Socket не подключен');
        alert('Ошибка соединения с сервером');
        return;
    }
    
    if (!neighborRoom) {
        console.error('Комната чата не определена');
        alert('Сначала войдите в чат соседей');
        return;
    }
    
    const displayName = neighborDisplayName || 'Сосед';
    const userEmail = currentUserEmail || 'guest@example.com';
    
    console.log('📤 Отправка сообщения в комнату:', neighborRoom, 'Текст:', message);
    
    socket.emit('send_message', {
        room: neighborRoom,
        user_name: displayName,
        user_email: userEmail,
        message: message
    }, (response) => {
        console.log('Ответ сервера на send_message:', response);
        if (response && response.error) {
            alert('Ошибка отправки: ' + response.error);
        }
    });
    
    const messagesDiv = document.getElementById('neighborMessages');
    if (messagesDiv) {
        messagesDiv.innerHTML += `
            <div class="chat-message" style="background:#e0f2fe; border-radius:12px; padding:8px 12px; margin-bottom:8px;">
                <div>
                    <span class="user" style="font-weight:bold; color:#1E3A8A;">${displayName}</span>
                    <span class="time" style="font-size:0.7rem; color:#9ca3af; margin-left:8px;">${new Date().toLocaleTimeString()}</span>
                </div>
                <div class="text" style="margin-top:4px;">${message}</div>
            </div>
        `;
        messagesDiv.scrollTop = messagesDiv.scrollHeight;
    }
    
    input.value = '';
}

// ============================================================
// PUSH-УВЕДОМЛЕНИЯ
// ============================================================
function initPushNotifications() {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
        console.log('Push не поддерживается');
        return;
    }
    
    Notification.requestPermission().then(permission => {
        if (permission === 'granted') {
            subscribeToPush();
        }
    });
}

async function subscribeToPush() {
    try {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(window.VAPID_PUBLIC_KEY)
        });
        
        const email = currentUserEmail || localStorage.getItem('userEmail');
        if (email) {
            await fetch('/api/subscribe_push', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    user_email: email,
                    subscription: subscription
                })
            });
        }
    } catch (error) {
        console.error('Push subscription error:', error);
    }
}

function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
}

// ============================================================
// КАРТОЧКА КВАРТИРЫ
// ============================================================
async function showFlatDetails(flatId) {
    try {
        const response = await fetch(`/api/flats/${flatId}`);
        const flat = await response.json();
        
        const detailsDiv = document.getElementById('flatDetails');
        if (!detailsDiv) return;
        
        let photoHtml = '';
        if (flat.photos && flat.photos.length > 0 && flat.photos[0]) {
            photoHtml = `
                <div style="margin-bottom: 15px;">
                    <img src="${flat.photos[0]}" alt="Фото квартиры" 
                         style="width:100%; max-height:300px; object-fit:cover; border-radius:12px; 
                                box-shadow: 0 2px 8px rgba(0,0,0,0.1);">
                </div>
            `;
        } else {
            photoHtml = `
                <div style="margin-bottom: 15px; background: #e5e7eb; height:200px; 
                            display:flex; align-items:center; justify-content:center; 
                            border-radius:12px; font-size:3rem;">
                    🏠
                </div>
            `;
        }
        
        let parkingHtml = '';
        if (flat.has_parking) {
            parkingHtml = `
                <div style="background: #e8f5e9; padding: 10px; border-radius: 8px; margin: 10px 0;">
                    <strong>🅿️ Парковка:</strong> ${flat.parking_price.toLocaleString()} ₽ / месяц
                </div>
            `;
        } else {
            parkingHtml = `
                <div style="background: #f5f5f5; padding: 10px; border-radius: 8px; margin: 10px 0; color: #6b7280;">
                    🅿️ Парковка не предусмотрена
                </div>
            `;
        }
        
        const amenitiesHtml = flat.amenities 
            ? `<div class="amenities">${flat.amenities.map(a => `<span class="amenity-badge">${a}</span>`).join('')}</div>`
            : '';
        
        detailsDiv.innerHTML = `
            ${photoHtml}
            <h2>${flat.address}</h2>
            <p><strong>${flat.price.toLocaleString()} ₽ / месяц</strong></p>
            <p>${flat.rooms} комнаты, ${flat.square} м²</p>
            <p><strong>Категория:</strong> ${flat.category}</p>
            ${parkingHtml}
            <p>${flat.description || ''}</p>
            ${amenitiesHtml}
            <p><small>📍 ${flat.city_name}, ${flat.address}</small></p>
            <hr>
            <h3>Почему эта квартира?</h3>
            <ul>
                <li>✅ Официальный договор аренды</li>
                <li>✅ Современный дизайн, новая мебель и техника</li>
                <li>✅ Дополнительные сервисы 24/7</li>
                <li>✅ Можно с детьми и животными</li>
                <li>💳 Онлайн-оплата банковской картой</li>
            </ul>
        `;
        
        document.getElementById('bookingFlatId').value = flatId;
        document.getElementById('flatModal').style.display = 'block';
        
        await loadDistrictRating(flatId);
        await loadBestDates(flatId);
        await loadRecommendations(flatId);
        setupPriceSubscription();
        
        saveToHistory(flatId);
        
    } catch (error) {
        console.error('Ошибка загрузки квартиры:', error);
        alert('Не удалось загрузить детали квартиры');
    }
}

// ============================================================
// РЕЙТИНГ РАЙОНА
// ============================================================
async function loadDistrictRating(flatId) {
    try {
        const response = await fetch(`/api/district_rating/${flatId}`);
        const rating = await response.json();
        
        const ratingContainer = document.getElementById('districtRatingBlock');
        const starsContainer = document.getElementById('ratingStars');
        
        if (starsContainer) {
            let starsHtml = '<div class="rating-stars">';
            for (let i = 0; i < rating.max_stars; i++) {
                starsHtml += `<span class="star ${i < rating.total_stars ? 'filled' : ''}">★</span>`;
            }
            starsHtml += `</div><div><small>🚇 Метро: ${rating.metro}⭐ | 🏫 Школы: ${rating.schools}⭐ | 🌳 Парки: ${rating.parks}⭐ | 🛒 Магазины: ${rating.shops}⭐</small></div>`;
            starsContainer.innerHTML = starsHtml;
            if (ratingContainer) ratingContainer.style.display = 'block';
        }
    } catch (error) {
        console.error('Ошибка загрузки рейтинга:', error);
    }
}

// ============================================================
// ПЛАНИРОВЩИК ВРЕМЕНИ
// ============================================================
async function loadBestDates(flatId) {
    try {
        const response = await fetch(`/api/best_dates/${flatId}`);
        const data = await response.json();
        
        const detailsDiv = document.getElementById('flatDetails');
        if (!detailsDiv || !data.recommendations || data.recommendations.length === 0) return;
        
        const datesHtml = `
            <div style="margin: 15px 0; padding: 15px; background: #f0f9ff; border-radius: 12px; border: 1px solid #bae6fd;">
                <h4>📅 Рекомендуемые даты заезда</h4>
                <div style="display: flex; gap: 10px; flex-wrap: wrap; margin-top: 8px;">
                    ${data.recommendations.map(d => `<span style="background: #1E3A8A; color: white; padding: 4px 12px; border-radius: 20px; font-size: 0.8rem;">${d}</span>`).join('')}
                </div>
                <small style="color: #6b7280;">💡 Рекомендуем выбирать выходные дни — выше вероятность свободных дат</small>
            </div>
        `;
        detailsDiv.insertAdjacentHTML('beforeend', datesHtml);
    } catch (error) {
        console.error('Ошибка загрузки рекомендаций дат:', error);
    }
}

// ============================================================
// УМНЫЙ ПОДБОР
// ============================================================
async function loadRecommendations(flatId) {
    try {
        const response = await fetch(`/api/recommendations/${flatId}`);
        const recommendations = await response.json();
        
        const detailsDiv = document.getElementById('flatDetails');
        if (!detailsDiv || !recommendations || recommendations.length === 0) return;
        
        let recHtml = `
            <div style="margin: 15px 0; padding: 15px; background: #f8fafc; border-radius: 12px; border: 1px solid #e5e7eb;">
                <h4>🔍 Похожие квартиры</h4>
                <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; margin-top: 10px;">
        `;
        recommendations.forEach(r => {
            let catClass = 'econom';
            if (r.category === 'Люкс') catClass = 'lux';
            if (r.category === 'Делюкс') catClass = 'deluxe';
            
            recHtml += `
                <div onclick="showFlatDetails(${r.id})" style="background: white; border-radius: 8px; padding: 10px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); cursor: pointer;">
                    <div style="font-weight: bold; font-size: 0.85rem;">${r.address}</div>
                    <div style="color: #1E3A8A; font-weight: bold;">${r.price.toLocaleString()} ₽</div>
                    <div style="font-size: 0.75rem; color: #6b7280;">${r.rooms} комн. • ${r.square} м²</div>
                    <div class="flat-category ${catClass}" style="font-size: 0.6rem;">${r.category}</div>
                </div>
            `;
        });
        recHtml += `
                </div>
                <small style="color: #6b7280;">💡 Похожие квартиры по цене (±20%) и количеству комнат</small>
            </div>
        `;
        detailsDiv.insertAdjacentHTML('beforeend', recHtml);
    } catch (error) {
        console.error('Ошибка загрузки рекомендаций:', error);
    }
}

// ============================================================
// ПОДПИСКА НА СНИЖЕНИЕ ЦЕНЫ
// ============================================================
function setupPriceSubscription() {
    const subscribeBtn = document.getElementById('subscribePriceBtn');
    if (subscribeBtn) {
        subscribeBtn.onclick = async () => {
            const email = document.getElementById('userEmail').value;
            const flatId = document.getElementById('bookingFlatId').value;
            const targetPrice = document.getElementById('targetPriceInput')?.value;
            
            if (!email) {
                alert('Введите email в форме бронирования');
                return;
            }
            if (!targetPrice) {
                alert('Введите желаемую цену');
                return;
            }
            
            try {
                const response = await fetch('/api/subscribe_price', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        user_email: email,
                        flat_id: parseInt(flatId),
                        target_price: parseInt(targetPrice)
                    })
                });
                
                const result = await response.json();
                if (result.success) {
                    alert(result.message);
                } else {
                    alert('Ошибка: ' + result.error);
                }
            } catch (error) {
                console.error('Ошибка подписки:', error);
                alert('Ошибка сервера');
            }
        };
    }
}

// ============================================================
// ИСТОРИЯ ПРОСМОТРОВ
// ============================================================
function saveToHistory(flatId) {
    try {
        let history = JSON.parse(localStorage.getItem('viewHistory') || '[]');
        history = history.filter(id => id !== flatId);
        history.unshift(flatId);
        if (history.length > 20) history.pop();
        localStorage.setItem('viewHistory', JSON.stringify(history));
    } catch (error) {
        console.error('Ошибка сохранения истории:', error);
    }
}

function getHistory() {
    try {
        return JSON.parse(localStorage.getItem('viewHistory') || '[]');
    } catch {
        return [];
    }
}

// ============================================================
// СРАВНЕНИЕ КВАРТИР
// ============================================================
function toggleCompare(flatId) {
    const index = compareList.indexOf(flatId);
    if (index > -1) {
        compareList.splice(index, 1);
    } else if (compareList.length < 3) {
        compareList.push(flatId);
    } else {
        alert('Можно сравнить не более 3 квартир');
        return;
    }
    updateCompareButton();
    document.querySelectorAll('.compare-checkbox').forEach(cb => {
        cb.checked = compareList.includes(parseInt(cb.dataset.id));
    });
}

function updateCompareButton() {
    let btn = document.getElementById('compareBtn');
    if (compareList.length > 1) {
        if (!btn) {
            btn = document.createElement('button');
            btn.id = 'compareBtn';
            btn.className = 'compare-btn';
            btn.innerHTML = `📊 Сравнить выбранные (<span id="compareCount">${compareList.length}</span>)`;
            btn.onclick = showCompare;
            const container = document.getElementById('flatsList');
            if (container) container.parentNode.insertBefore(btn, container);
        } else {
            btn.innerHTML = `📊 Сравнить выбранные (<span id="compareCount">${compareList.length}</span>)`;
            btn.style.display = 'block';
        }
    } else if (btn) {
        btn.style.display = 'none';
    }
}

async function showCompare() {
    if (compareList.length < 2) {
        alert('Выберите минимум 2 квартиры для сравнения');
        return;
    }
    
    try {
        const response = await fetch('/api/compare', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: compareList })
        });
        const flats = await response.json();
        
        if (flats.error) {
            alert(flats.error);
            return;
        }
        
        let modal = document.getElementById('compareModal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'compareModal';
            modal.className = 'modal';
            modal.innerHTML = `
                <div class="modal-content">
                    <span class="close" onclick="document.getElementById('compareModal').style.display='none'">&times;</span>
                    <div id="compareContent"></div>
                    <button class="compare-close" onclick="document.getElementById('compareModal').style.display='none'">Закрыть</button>
                </div>
            `;
            document.body.appendChild(modal);
        }
        
        const content = document.getElementById('compareContent');
        if (!content) return;
        
        let html = '<h2>📊 Сравнение квартир</h2>';
        html += '<table class="compare-table"><tr><th>Параметр</th>';
        flats.forEach(f => html += `<th>${f.address}</th>`);
        html += '</tr>';
        
        const params = [
            { key: 'price', label: 'Цена (₽/мес)' },
            { key: 'rooms', label: 'Комнаты' },
            { key: 'square', label: 'Площадь (м²)' },
            { key: 'category', label: 'Категория' },
            { key: 'has_parking', label: 'Парковка' },
            { key: 'parking_price', label: 'Парковка (₽/мес)' }
        ];
        
        params.forEach(p => {
            html += `<tr><td><strong>${p.label}</strong></td>`;
            flats.forEach(f => {
                let val = f[p.key];
                if (p.key === 'has_parking') {
                    val = val ? '✅ Есть' : '❌ Нет';
                } else if (p.key === 'parking_price') {
                    val = val ? val.toLocaleString() : '—';
                } else if (p.key === 'price') {
                    val = val.toLocaleString();
                }
                html += `<td>${val}</td>`;
            });
            html += '</tr>';
        });
        
        html += '</table>';
        content.innerHTML = html;
        modal.style.display = 'block';
        
    } catch (error) {
        console.error('Ошибка сравнения:', error);
        alert('Ошибка загрузки данных для сравнения');
    }
}

// ============================================================
// ГАМИФИКАЦИЯ
// ============================================================
async function addPoints(email, action) {
    if (!email) return;
    try {
        await fetch('/api/add_points', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ user_email: email, action: action })
        });
    } catch (error) {
        console.error('Ошибка начисления баллов:', error);
    }
}

// ============================================================
// ЗАСЕЛЕНИЕ
// ============================================================
async function moveIn(bookingId) {
    const email = currentUserEmail;
    if (!email) {
        alert('Пожалуйста, войдите в профиль');
        return;
    }
    
    if (!confirm('🚪 Вы уверены, что хотите заселиться в эту квартиру?')) return;
    
    try {
        const response = await fetch('/api/move_in', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                booking_id: bookingId,
                user_email: email
            })
        });
        const result = await response.json();
        if (result.success) {
            alert('✅ ' + result.message);
            await showProfile();
        } else {
            alert('❌ Ошибка: ' + result.error);
        }
    } catch (error) {
        console.error('Ошибка заселения:', error);
        alert('Ошибка сервера');
    }
}

// ============================================================
// ПРОФИЛЬ ПОЛЬЗОВАТЕЛЯ
// ============================================================
async function showProfile() {
    const email = currentUserEmail;
    if (!email) {
        alert('Пожалуйста, введите email в форме бронирования');
        return;
    }
    
    try {
        const pointsResponse = await fetch(`/api/user_points/${encodeURIComponent(email)}`);
        const userData = await pointsResponse.json();
        
        const shopResponse = await fetch('/api/shop_items');
        const shopItems = await shopResponse.json();
        
        const bookingsResponse = await fetch(`/api/my-bookings?email=${encodeURIComponent(email)}`);
        const bookings = await bookingsResponse.json();
        
        const rentalsResponse = await fetch(`/api/active_rentals/${encodeURIComponent(email)}`);
        const rentals = await rentalsResponse.json();
        
        // ===== ИСТОРИЯ ПРОСМОТРОВ =====
        const history = getHistory();
        let historyHtml = '';
        if (history.length > 0) {
            historyHtml = '<h3>📜 Недавние просмотры</h3><div style="display:flex; flex-wrap:wrap; gap:10px; margin:10px 0;">';
            for (const id of history.slice(0, 5)) {
                try {
                    const flatRes = await fetch(`/api/flats/${id}`);
                    const flat = await flatRes.json();
                    historyHtml += `
                        <div onclick="showFlatDetails(${id})" style="background:#f3f4f6; padding:8px 12px; border-radius:8px; cursor:pointer; font-size:0.85rem;">
                            ${flat.address} — ${flat.price.toLocaleString()} ₽
                        </div>
                    `;
                } catch (e) {}
            }
            historyHtml += '</div>';
        }
        
        // ===== БРОНИРОВАНИЯ =====
        let bookingsHtml = '';
        if (bookings && bookings.length > 0) {
            bookingsHtml = '<h3>📋 Мои бронирования</h3>';
            bookingsHtml += '<div style="display:flex; flex-direction:column; gap:8px; margin:10px 0;">';
            bookings.forEach(b => {
                const statusColor = b.status === 'confirmed' ? '#10b981' : '#f59e0b';
                const statusText = b.status === 'confirmed' ? '✅ Подтверждено' : '⏳ Ожидает';
                
                const hasActiveRental = rentals && rentals.some(r => r.booking_id === b.id);
                
                bookingsHtml += `
                    <div style="background:#f9fafb; padding:10px 14px; border-radius:8px; border-left: 4px solid ${statusColor};">
                        <div style="font-weight:bold;">${b.address}</div>
                        <div style="font-size:0.85rem; color:#6b7280;">
                            📅 ${b.start_date} — ${b.end_date}
                        </div>
                        <div style="font-size:0.8rem; margin-top:4px;">
                            <span style="color:${statusColor};">${statusText}</span>
                            ${b.total_amount ? `| 💳 ${b.total_amount.toLocaleString()} ₽` : ''}
                        </div>
                        ${b.status === 'confirmed' && !hasActiveRental ? `
                            <button onclick="moveIn(${b.id})" 
                                    style="margin-top:8px; background:#10b981; color:white; border:none; padding:4px 12px; border-radius:6px; cursor:pointer; font-size:0.8rem;">
                                🚪 Заселиться
                            </button>
                        ` : ''}
                        ${hasActiveRental ? `<div style="margin-top:8px; font-size:0.8rem; color:#10b981;">✅ Вы уже заселены</div>` : ''}
                    </div>
                `;
            });
            bookingsHtml += '</div>';
        } else {
            bookingsHtml = '<p style="color:#6b7280;">У вас пока нет бронирований</p>';
        }
        
        // ===== АКТИВНЫЕ АРЕНДЫ =====
        let rentalsHtml = '';
        if (rentals && rentals.length > 0) {
            rentalsHtml = '<h3>🏠 Мои квартиры (активные аренды)</h3>';
            rentalsHtml += '<div style="display:flex; flex-direction:column; gap:12px; margin:10px 0;">';
            for (const r of rentals) {
                const photo = r.photos && r.photos[0] ? r.photos[0] : '';
                
                let qrHtml = '';
                try {
                    const qrResponse = await fetch(`/api/virtual_key/${r.id}?email=${encodeURIComponent(email)}`);
                    const qrData = await qrResponse.json();
                    if (qrData.success) {
                        qrHtml = `
                            <div style="display:flex; gap:15px; align-items:center; margin-top:10px; background:#f8fafc; padding:10px; border-radius:8px;">
                                <div style="text-align:center;">
                                    <img src="data:image/png;base64,${qrData.qr_code}" 
                                         style="width:100px; height:100px; border-radius:8px; border:2px solid #1E3A8A; cursor:pointer;" 
                                         alt="QR-ключ"
                                         onclick="showQRFull('${qrData.qr_code}', '${qrData.address}')">
                                    <div style="font-size:0.65rem; color:#6b7280; margin-top:4px;">
                                        🔑 Действует до: ${qrData.valid_to.split(' ')[0]}
                                    </div>
                                </div>
                                <div style="flex:1;">
                                    <div style="font-size:0.85rem; color:#10b981;">✅ Активный ключ</div>
                                    <div style="font-size:0.75rem; color:#6b7280;">💡 Приложите телефон к считывателю</div>
                                    <div style="display:flex; gap:8px; margin-top:6px;">
                                        <button onclick="downloadQR('${qrData.qr_code}', '${qrData.address}')" 
                                                style="background:#1E3A8A; color:white; border:none; padding:4px 10px; border-radius:4px; cursor:pointer; font-size:0.7rem;">
                                            📥 Скачать
                                        </button>
                                        <button onclick="showQRFull('${qrData.qr_code}', '${qrData.address}')" 
                                                style="background:#10b981; color:white; border:none; padding:4px 10px; border-radius:4px; cursor:pointer; font-size:0.7rem;">
                                            🔍 Увеличить
                                        </button>
                                    </div>
                                </div>
                            </div>
                        `;
                    }
                } catch (e) {
                    console.error('Ошибка загрузки QR-кода:', e);
                }
                
                rentalsHtml += `
                    <div style="background:white; border-radius:12px; padding:14px; box-shadow:0 2px 8px rgba(0,0,0,0.08);">
                        <div style="display:flex; gap:12px; align-items:center;">
                            ${photo ? `<img src="${photo}" style="width:80px; height:80px; object-fit:cover; border-radius:8px;">` : '<div style="width:80px; height:80px; background:#e5e7eb; border-radius:8px; display:flex; align-items:center; justify-content:center; font-size:2rem;">🏠</div>'}
                            <div style="flex:1;">
                                <div style="font-weight:bold;">${r.address}</div>
                                <div style="font-size:0.85rem; color:#6b7280;">📅 ${r.move_in_date} — ${r.move_out_date}</div>
                                <div style="font-size:0.85rem; color:#10b981;">✅ Заселены</div>
                            </div>
                            <div style="display:flex; flex-direction:column; gap:6px;">
                                <button onclick="showRentalServices(${r.id}, '${r.address}')" 
                                        style="background:#1E3A8A; color:white; border:none; padding:6px 12px; border-radius:6px; cursor:pointer; font-size:0.75rem;">
                                    🛎️ Услуги
                                </button>
                                <button onclick="showCheckoutModal(${r.id})" 
                                        style="background:#ef4444; color:white; border:none; padding:6px 12px; border-radius:6px; cursor:pointer; font-size:0.75rem;">
                                    🚪 Выселиться
                                </button>
                            </div>
                        </div>
                        ${qrHtml}
                    </div>
                `;
            }
            rentalsHtml += '</div>';
        } else {
            rentalsHtml = '<p style="color:#6b7280;">У вас пока нет активных аренд. Забронируйте квартиру и заселитесь!</p>';
        }
        
        // ===== КУДА СХОДИТЬ =====
        let placesHtml = '';
        if (rentals && rentals.length > 0) {
            const firstRental = rentals[0];
            try {
                const placesResponse = await fetch(`/api/places/${firstRental.flat_id}`);
                const places = await placesResponse.json();
                if (places && places.length > 0) {
                    placesHtml = '<h3>🗺️ Куда сходить рядом</h3>';
                    placesHtml += '<div style="display:grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap:12px; margin:10px 0;">';
                    places.forEach(p => {
                        placesHtml += `
                            <div style="background:white; border-radius:12px; padding:12px; box-shadow:0 1px 4px rgba(0,0,0,0.08); border:1px solid #e5e7eb;">
                                <div style="font-size:2rem;">${p.icon}</div>
                                <div style="font-weight:bold; font-size:0.9rem;">${p.name}</div>
                                <div style="font-size:0.75rem; color:#6b7280;">${p.description}</div>
                                <div style="font-size:0.75rem; color:#1E3A8A; margin-top:6px;">📍 ${p.distance}</div>
                            </div>
                        `;
                    });
                    placesHtml += '</div>';
                    placesHtml += '<small style="color:#6b7280;">💡 Рекомендации основаны на вашем местоположении</small>';
                }
            } catch (e) {
                console.error('Ошибка загрузки мест:', e);
            }
        }
        
        // ===== НАСТРОЙКА СОСЕДСКОГО ЧАТА =====
        const neighborHtml = `
            <hr>
            <div style="margin-top:15px; padding:15px; background:#f0f9ff; border-radius:12px; border:1px solid #bae6fd;">
                <h4>🏘️ Соседский чат</h4>
                <div class="form-group">
                    <label>Выберите дом, в котором вы арендуете квартиру:</label>
                    <select id="flatSelectForChat" style="width:100%; padding:8px; border:1px solid #e5e7eb; border-radius:6px;">
                        <option value="">Выберите дом, в котором вы арендуете квартиру...</option>
                    </select>
                </div>
                <div class="form-group" style="display:flex; align-items:center; gap:10px;">
                    <input type="checkbox" id="anonymousCheckbox">
                    <label>Оставаться анонимным (соседи будут видеть только номер квартиры)</label>
                </div>
                <button onclick="joinNeighborChat()" style="background:#1E3A8A; color:white; border:none; padding:8px 16px; border-radius:6px; cursor:pointer; width:100%;">
                    💬 Открыть чат соседей
                </button>
            </div>
        `;
        
        const profileDiv = document.getElementById('profileContent');
        if (!profileDiv) return;
        
        profileDiv.innerHTML = `
            <h2>👤 Мой профиль</h2>
            <div><strong>${email}</strong></div>
            <div style="font-size: 2rem; color: #1E3A8A;">⭐ ${userData.points} баллов</div>
            <div><strong>Уровень:</strong> ${userData.level}</div>
            <div><strong>Достижения:</strong><br>
                ${userData.achievements.map(a => {
                    let name = '';
                    if (a.achievement_type === 'first_booking') name = '🎖️ Первая бронь';
                    else if (a.achievement_type === 'five_bookings') name = '🏅 Эксперт (5 броней)';
                    else if (a.achievement_type === 'ten_bookings') name = '🏆 Гуру (10 броней)';
                    return `<span class="achievement-badge">${name}</span>`;
                }).join('') || 'Нет достижений'}
            </div>
            <hr>
            ${bookingsHtml}
            ${rentalsHtml}
            ${placesHtml}
            ${neighborHtml}
            <hr>
            <h3>🛍️ Магазин сувениров</h3>
            <div id="shopItemsList">
                ${shopItems.map(item => `
                    <div class="shop-item">
                        <div>
                            <div class="shop-item-name">${item.name}</div>
                            <div class="shop-item-desc">${item.description}</div>
                        </div>
                        <div>
                            <span class="shop-item-cost">${item.points_cost} ⭐</span>
                            <button class="redeem-btn" data-id="${item.id}">Обменять</button>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
        
        document.querySelectorAll('.redeem-btn').forEach(btn => {
            btn.onclick = async (e) => {
                const itemId = btn.getAttribute('data-id');
                const response = await fetch('/api/redeem_item', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ user_email: email, item_id: parseInt(itemId) })
                });
                const result = await response.json();
                if (result.success) {
                    alert(result.message);
                    showProfile();
                } else {
                    alert(result.error);
                }
            };
        });
        
        document.getElementById('profileModal').style.display = 'block';
        
        loadUserFlatsForChat();
        loadNeighborProfile();
        
    } catch (error) {
        console.error('Ошибка загрузки профиля:', error);
        alert('Ошибка загрузки профиля');
    }
}

// ============================================================
// СОСЕДСКИЙ ЧАТ
// ============================================================
async function loadUserFlatsForChat() {
    const email = currentUserEmail;
    if (!email) {
        console.warn('Email не найден, не могу загрузить квартиры для чата');
        const select = document.getElementById('flatSelectForChat');
        if (select) {
            select.innerHTML = '<option value="">Сначала забронируйте квартиру</option>';
        }
        return;
    }
    
    try {
        const bookingsResponse = await fetch(`/api/my-bookings?email=${encodeURIComponent(email)}`);
        const bookings = await bookingsResponse.json();
        
        console.log('📋 Бронирования для чата:', bookings);
        
        const profileResponse = await fetch(`/api/neighbor_profile/${encodeURIComponent(email)}`);
        const profile = await profileResponse.json();
        
        const select = document.getElementById('flatSelectForChat');
        if (!select) return;
        select.innerHTML = '<option value="">Выберите дом, в котором вы арендуете квартиру...</option>';
        
        if (!bookings || bookings.length === 0) {
            select.innerHTML = '<option value="">Нет бронирований</option>';
            return;
        }
        
        const flatMap = {};
        bookings.forEach(b => {
            if (!flatMap[b.flat_id]) {
                flatMap[b.flat_id] = {
                    address: b.address,
                    flat_number: '',
                    city: b.city_name || ''
                };
            }
        });
        
        if (profile && profile.flat_id && profile.flat_number) {
            if (flatMap[profile.flat_id]) {
                flatMap[profile.flat_id].flat_number = profile.flat_number;
            }
        }
        
        for (const [id, data] of Object.entries(flatMap)) {
            const option = document.createElement('option');
            option.value = id;
            const displayText = data.flat_number ? `${data.address}, кв ${data.flat_number}` : data.address;
            option.textContent = displayText;
            option.dataset.address = data.address;
            select.appendChild(option);
        }
        
        console.log('✅ Загружено квартир для чата:', Object.keys(flatMap).length);
        
    } catch (error) {
        console.error('Ошибка загрузки квартир для чата:', error);
        const select = document.getElementById('flatSelectForChat');
        if (select) {
            select.innerHTML = '<option value="">Ошибка загрузки</option>';
        }
    }
}

async function loadNeighborProfile() {
    const email = currentUserEmail;
    if (!email) return;
    
    try {
        const response = await fetch(`/api/neighbor_profile/${encodeURIComponent(email)}`);
        const profile = await response.json();
        if (profile && profile.flat_id) {
            const select = document.getElementById('flatSelectForChat');
            if (select) {
                select.value = profile.flat_id;
            }
            if (document.getElementById('anonymousCheckbox')) {
                document.getElementById('anonymousCheckbox').checked = profile.is_anonymous === 1;
            }
        }
    } catch (e) {
        console.error('Ошибка загрузки профиля соседа:', e);
    }
}

function joinNeighborChat() {
    const email = currentUserEmail;
    if (!email) {
        alert('Пожалуйста, войдите в профиль');
        return;
    }
    
    const userName = localStorage.getItem('chatUserName') || 'Сосед';
    
    // Сохраняем профиль перед входом
    const flatId = document.getElementById('flatSelectForChat').value;
    const isAnonymous = document.getElementById('anonymousCheckbox').checked ? 1 : 0;
    
    if (!flatId) {
        alert('Выберите дом, в котором вы арендуете квартиру');
        return;
    }
    
    const flatNumber = prompt('Введите номер вашей квартиры (например: 10):');
    if (!flatNumber || flatNumber.trim() === '') {
        alert('Номер квартиры обязателен');
        return;
    }
    
    // Сохраняем профиль
    fetch('/api/neighbor_profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            user_email: email,
            flat_id: parseInt(flatId),
            flat_number: flatNumber.trim(),
            is_anonymous: isAnonymous
        })
    })
    .then(res => res.json())
    .then(result => {
        if (result.success) {
            alert(result.message);
            // Входим в чат
            socket.emit('join_neighborhood', {
                user_email: email,
                user_name: userName
            }, (response) => {
                console.log('Ответ сервера на join_neighborhood:', response);
                if (response && response.room) {
                    neighborRoom = response.room;
                    neighborDisplayName = response.display_name || userName;
                    console.log('✅ Подключен к соседскому чату. Комната:', neighborRoom);
                    alert(`🏘️ Вы вошли в чат вашего ЖК! Вас видят как: ${neighborDisplayName}`);
                    openNeighborChat();
                } else {
                    alert('❌ Ошибка входа в чат: ' + (response?.error || 'Неизвестная ошибка'));
                }
            });
        } else {
            alert('Ошибка сохранения профиля: ' + result.error);
        }
    })
    .catch(err => {
        console.error('Ошибка сохранения профиля:', err);
        alert('Ошибка сохранения профиля');
    });
}

function openNeighborChat() {
    if (!neighborRoom) {
        alert('Сначала войдите в чат соседей через кнопку "Открыть чат соседей"');
        return;
    }
    
    let neighborModal = document.getElementById('neighborChatModal');
    
    if (!neighborModal) {
        neighborModal = document.createElement('div');
        neighborModal.id = 'neighborChatModal';
        neighborModal.className = 'modal';
        neighborModal.innerHTML = `
            <div class="modal-content" style="max-width:500px;">
                <span class="close-neighbor-chat" style="position:absolute; right:20px; top:15px; font-size:28px; font-weight:bold; cursor:pointer; color:#aaa;" onclick="document.getElementById('neighborChatModal').style.display='none'">&times;</span>
                <h2>🏘️ Чат ЖК</h2>
                <div style="font-size:0.85rem; color:#6b7280; margin-bottom:10px;">
                    Вы в чате вашего жилого комплекса. Здесь общаются соседи.
                </div>
                <div class="chat-container" style="height:350px; display:flex; flex-direction:column; background:white; border-radius:16px; overflow:hidden; border:1px solid #e5e7eb;">
                    <div style="background:#f0f9ff; padding:8px 16px; border-bottom:1px solid #bae6fd; display:flex; justify-content:space-between; align-items:center;">
                        <span>🏘️ Чат ЖК</span>
                        <span style="font-size:0.75rem; color:#6b7280;">${neighborDisplayName || 'Аноним'}</span>
                    </div>
                    <div class="chat-messages" id="neighborMessages" style="flex:1; overflow-y:auto; padding:15px; background:#f9fafb;"></div>
                    <div class="chat-input-area" style="display:flex; padding:12px; background:white; border-top:1px solid #e5e7eb; gap:10px;">
                        <input type="text" id="neighborChatInput" placeholder="Сообщение соседям..." onkeypress="if(event.key==='Enter') sendNeighborMessage()" style="flex:1; padding:10px; border:1px solid #e5e7eb; border-radius:24px;">
                        <button onclick="sendNeighborMessage()" style="background:#1E3A8A; color:white; border:none; padding:8px 20px; border-radius:24px; cursor:pointer;">Отправить</button>
                    </div>
                </div>
                <p style="font-size:0.8rem; color:#6b7280; margin-top:8px;">💡 Чат анонимный. Соседи видят ваш номер квартиры.</p>
            </div>
        `;
        document.body.appendChild(neighborModal);
        
        neighborModal.addEventListener('click', (event) => {
            if (event.target === neighborModal) {
                neighborModal.style.display = 'none';
            }
        });
    }
    
    neighborModal.style.display = 'block';
    
    setTimeout(() => {
        const input = document.getElementById('neighborChatInput');
        if (input) input.focus();
    }, 300);
}

// ============================================================
// УСЛУГИ
// ============================================================
async function showRentalServices(rentalId, address) {
    const email = currentUserEmail;
    if (!email) {
        alert('Пожалуйста, войдите в профиль');
        return;
    }
    
    const profileModal = document.getElementById('profileModal');
    if (profileModal) profileModal.style.display = 'none';
    
    const addressSpan = document.getElementById('serviceRentalAddress');
    if (addressSpan) {
        addressSpan.textContent = address;
    }
    
    try {
        const response = await fetch('/api/services');
        const services = await response.json();
        
        let html = '<div style="display:flex; flex-direction:column; gap:10px; margin-top:15px;">';
        services.forEach(s => {
            const isFree = s.price === 0;
            const priceText = isFree ? '🆓 Бесплатно' : `${s.price.toLocaleString()} ₽`;
            const pointsText = isFree ? '' : ' (+10 баллов за заказ)';
            
            html += `
                <div style="background:#f9fafb; padding:12px 16px; border-radius:10px; display:flex; justify-content:space-between; align-items:center; ${isFree ? 'border: 2px solid #fbbf24;' : ''}">
                    <div>
                        <div style="font-weight:bold;">${s.name}</div>
                        <div style="font-size:0.85rem; color:#6b7280;">${s.description}</div>
                        <div style="font-size:0.85rem; color:${isFree ? '#f59e0b' : '#1E3A8A'}; font-weight:${isFree ? 'bold' : 'normal'};">
                            ${priceText}
                            ${pointsText}
                        </div>
                    </div>
                    <div>
                        <input type="number" id="qty_${s.id}" value="1" min="1" max="10" style="width:50px; padding:4px; border:1px solid #e5e7eb; border-radius:4px;" ${isFree ? 'value="1" min="1" max="1" readonly' : ''}>
                        <button onclick="orderService(${rentalId}, ${s.id})" style="background:${isFree ? '#f59e0b' : '#1E3A8A'}; color:white; border:none; padding:6px 14px; border-radius:6px; cursor:pointer;">
                            ${isFree ? '🎯 Заказать' : 'Заказать'}
                        </button>
                    </div>
                </div>
            `;
        });
        html += '</div>';
        
        document.getElementById('servicesList').innerHTML = html;
        document.getElementById('servicesModal').style.display = 'block';
    } catch (error) {
        console.error('Ошибка загрузки услуг:', error);
        alert('Ошибка загрузки услуг');
    }
}

async function orderService(rentalId, serviceId) {
    const qtyInput = document.getElementById(`qty_${serviceId}`);
    const quantity = qtyInput ? parseInt(qtyInput.value) || 1 : 1;
    const email = currentUserEmail;
    
    if (!email) {
        alert('Пожалуйста, войдите в профиль');
        return;
    }
    
    const response = await fetch('/api/order_service', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
            rental_id: rentalId, 
            service_id: serviceId, 
            quantity: quantity,
            user_email: email 
        })
    });
    const result = await response.json();
    alert(result.message || '✅ Услуга заказана!');
    
    if (result.success) {
        setTimeout(() => showProfile(), 500);
    }
}

// ============================================================
// QR-КОД
// ============================================================
function downloadQR(qrBase64, address) {
    const link = document.createElement('a');
    link.download = `QR-ключ_${address.replace(/[^a-zA-Zа-яА-Я0-9]/g, '_')}.png`;
    link.href = `data:image/png;base64,${qrBase64}`;
    link.click();
}

function showQRFull(qrBase64, address) {
    let modal = document.getElementById('qrModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'qrModal';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-content" style="max-width:400px; text-align:center;">
                <span class="close" onclick="document.getElementById('qrModal').style.display='none'">&times;</span>
                <h2>🔑 Виртуальный ключ</h2>
                <div id="qrFullContent"></div>
                <button onclick="document.getElementById('qrModal').style.display='none'" 
                        style="background:#6b7280; color:white; border:none; padding:8px 20px; border-radius:8px; cursor:pointer; margin-top:15px;">
                    Закрыть
                </button>
            </div>
        `;
        document.body.appendChild(modal);
    }
    document.getElementById('qrFullContent').innerHTML = `
        <img src="data:image/png;base64,${qrBase64}" 
             style="width:250px; height:250px; border-radius:12px; border:3px solid #1E3A8A;">
        <div style="margin-top:10px; font-weight:bold;">${address}</div>
        <div style="font-size:0.85rem; color:#6b7280;">Приложите к считывателю у двери</div>
    `;
    document.getElementById('qrModal').style.display = 'block';
}

// ============================================================
// ВЫСЕЛЕНИЕ
// ============================================================
async function showCheckoutModal(rentalId) {
    currentRentalId = rentalId;
    const email = currentUserEmail;
    if (!email) {
        alert('Пожалуйста, войдите в профиль');
        return;
    }
    
    const profileModal = document.getElementById('profileModal');
    if (profileModal) profileModal.style.display = 'none';
    
    try {
        const response = await fetch(`/api/checkout_preview/${rentalId}?email=${encodeURIComponent(email)}`);
        const data = await response.json();
        
        if (data.error) {
            alert(data.error);
            return;
        }
        
        const preview = document.getElementById('checkoutPreview');
        if (!preview) {
            console.error('Элемент checkoutPreview не найден');
            return;
        }
        
        preview.innerHTML = `
            <div style="background:#f0fdf4; padding:12px; border-radius:8px; border:1px solid #bbf7d0;">
                <div><strong>📖 Квартира:</strong> ${data.address}</div>
                <div><strong>📅 Заезд:</strong> ${data.move_in_date}</div>
                <div><strong>📅 Плановый выезд:</strong> ${data.move_out_date}</div>
                <div><strong>📊 Прожито дней:</strong> ${data.days_passed}</div>
                <div><strong>⏳ Осталось дней:</strong> ${data.days_left}</div>
                <div><strong>💰 Цена за день:</strong> ${data.daily_price} ₽</div>
                <hr>
                <div><strong>💰 Штраф за срочность:</strong> ${data.early_termination_fee.toLocaleString()} ₽</div>
                <div><strong>💰 Возврат за неиспользованные дни:</strong> ${data.refund_amount.toLocaleString()} ₽</div>
                <div style="font-size:1.2rem; font-weight:bold; color:#1E3A8A; margin-top:8px;">
                    Итого к оплате: ${data.total_payment.toLocaleString()} ₽
                </div>
                <div style="font-size:0.8rem; color:#6b7280; margin-top:5px;">${data.message}</div>
            </div>
        `;
        
        document.getElementById('selectedCheckoutDate').value = 'today';
        
        document.getElementById('checkoutToday').onclick = () => {
            document.getElementById('selectedCheckoutDate').value = 'today';
            document.getElementById('checkoutToday').style.background = '#1E3A8A';
            document.getElementById('checkoutToday').style.color = 'white';
            document.getElementById('checkoutTomorrow').style.background = '#6b7280';
            document.getElementById('checkoutTomorrow').style.color = 'white';
        };
        document.getElementById('checkoutTomorrow').onclick = () => {
            document.getElementById('selectedCheckoutDate').value = 'tomorrow';
            document.getElementById('checkoutTomorrow').style.background = '#1E3A8A';
            document.getElementById('checkoutTomorrow').style.color = 'white';
            document.getElementById('checkoutToday').style.background = '#6b7280';
            document.getElementById('checkoutToday').style.color = 'white';
        };
        
        document.getElementById('confirmCheckout').onclick = processCheckout;
        
        document.getElementById('checkoutModal').style.display = 'block';
    } catch (error) {
        console.error('Ошибка загрузки данных для выселения:', error);
        alert('Ошибка загрузки данных для выселения');
    }
}

async function processCheckout() {
    const email = currentUserEmail;
    if (!email) return;
    
    const rentalId = currentRentalId;
    const checkoutDate = document.getElementById('selectedCheckoutDate').value;
    const reason = document.getElementById('checkoutReason').value;
    const confirmKeys = document.getElementById('confirmKeys').checked;
    const confirmClean = document.getElementById('confirmClean').checked;
    
    if (!confirmKeys || !confirmClean) {
        alert('⚠️ Подтвердите возврат ключей и уборку');
        return;
    }
    
    if (!confirm('🚪 Вы уверены, что хотите выселиться?')) return;
    
    const response = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            rental_id: rentalId,
            user_email: email,
            checkout_date: checkoutDate,
            reason: reason,
            confirm_keys: confirmKeys,
            confirm_clean: confirmClean
        })
    });
    
    const result = await response.json();
    if (result.success) {
        alert(`${result.message}\n\n📋 Детали:\nКвартира: ${result.details.address}\nДата выселения: ${result.details.checkout_date}\nШтраф: ${result.details.early_fee} ₽\nВозврат: ${result.details.refund} ₽`);
        document.getElementById('checkoutModal').style.display = 'none';
        await showProfile();
    } else {
        alert('❌ Ошибка: ' + result.error);
    }
}

// ============================================================
// ОПЛАТА В ДЕМО-РЕЖИМЕ (С РАСЧЁТОМ ЦЕНЫ ЗА ДЕНЬ)
// ============================================================
function setupPointsOnBooking() {
    const bookingForm = document.getElementById('bookingForm');
    if (bookingForm && !bookingForm.hasAttribute('data-points-setup')) {
        bookingForm.setAttribute('data-points-setup', 'true');
        
        bookingForm.onsubmit = async (e) => {
            e.preventDefault();
            
            const email = document.getElementById('userEmail').value;
            if (email) currentUserEmail = email;
            localStorage.setItem('userEmail', email);
            
            const flatId = parseInt(document.getElementById('bookingFlatId').value);
            const flat = currentFlats.find(f => f.id === flatId);
            
            if (!flat) {
                alert('Ошибка: квартира не найдена');
                return;
            }
            
            const startDate = new Date(document.getElementById('startDate').value);
            const endDate = new Date(document.getElementById('endDate').value);
            const days = Math.max(1, Math.ceil((endDate - startDate) / (1000 * 60 * 60 * 24)));
            const dailyPrice = Math.round(flat.price / 30);
            const totalAmount = dailyPrice * days;
            
            currentBookingData = {
                flat_id: flatId,
                user_name: document.getElementById('userName').value,
                user_phone: document.getElementById('userPhone').value,
                user_email: email,
                start_date: document.getElementById('startDate').value,
                end_date: document.getElementById('endDate').value,
                passport_data: document.getElementById('passportData').value,
                amount: totalAmount,
                daily_price: dailyPrice,
                days: days
            };
            
            document.getElementById('bookingModal').style.display = 'none';
            document.getElementById('paymentAmount').textContent = `${currentBookingData.amount} ₽`;
            
            const paymentContent = document.getElementById('paymentContent');
            if (paymentContent && !document.getElementById('demoBadge')) {
                paymentContent.insertAdjacentHTML('afterbegin', 
                    '<div style="background:#fef3c7; padding:10px; border-radius:8px; margin-bottom:15px;">🎓 <strong>ДЕМО-РЕЖИМ</strong><br>Оплата не производится. Бронирование будет подтверждено автоматически.</div>'
                );
            }
            
            document.getElementById('paymentModal').style.display = 'block';
        };
    }
    
    const payButton = document.getElementById('payButton');
    if (payButton) {
        payButton.onclick = async () => {
            if (!currentBookingData) return;
            
            try {
                const bookingResponse = await fetch('/api/bookings', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(currentBookingData)
                });
                
                const bookingResult = await bookingResponse.json();
                if (!bookingResult.success) {
                    alert('Ошибка: ' + bookingResult.error);
                    return;
                }
                
                const paymentResponse = await fetch('/api/create_payment', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        booking_id: bookingResult.booking_id,
                        amount: currentBookingData.amount,
                        user_email: currentBookingData.user_email
                    })
                });
                
                const paymentResult = await paymentResponse.json();
                if (paymentResult.success) {
                    const confirmResponse = await fetch('/api/confirm_payment_demo', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            booking_id: bookingResult.booking_id,
                            payment_id: paymentResult.payment_id
                        })
                    });
                    
                    const confirmResult = await confirmResponse.json();
                    
                    await addPoints(currentBookingData.user_email, 'booking');
                    
                    const bookingsResponse = await fetch(`/api/my-bookings?email=${encodeURIComponent(currentBookingData.user_email)}`);
                    const bookings = await bookingsResponse.json();
                    
                    if (bookings.length === 1) {
                        await fetch('/api/earn_achievement', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ user_email: currentBookingData.user_email, achievement_type: 'first_booking' })
                        });
                        alert('🎉 Достижение разблокировано: Первая бронь!');
                    } else if (bookings.length === 5) {
                        await fetch('/api/earn_achievement', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ user_email: currentBookingData.user_email, achievement_type: 'five_bookings' })
                        });
                        alert('🏅 Достижение: Эксперт (5 броней)!');
                    } else if (bookings.length === 10) {
                        await fetch('/api/earn_achievement', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ user_email: currentBookingData.user_email, achievement_type: 'ten_bookings' })
                        });
                        alert('🏆 Достижение: Гуру (10 броней)!');
                    }
                    
                    alert(`✅ ${confirmResult.message || 'Бронирование подтверждено! +50 баллов за бронирование.'}`);
                    
                    document.getElementById('paymentModal').style.display = 'none';
                    document.getElementById('bookingForm').reset();
                    currentBookingData = null;
                } else {
                    alert('Ошибка создания платежа: ' + paymentResult.error);
                }
            } catch (error) {
                console.error('Ошибка оплаты:', error);
                alert('Ошибка сервера при оплате');
            }
        };
    }
}

// ============================================================
// ОФЛАЙН-ФУНКЦИИ
// ============================================================
async function saveFlatsToOffline(flats) {
    try {
        const db = await openDB();
        if (!db) return;
        const tx = db.transaction('flats', 'readwrite');
        const store = tx.objectStore('flats');
        for (const flat of flats) {
            store.put(flat);
        }
        await tx.done;
    } catch (error) {
        console.error('Ошибка сохранения в IndexedDB:', error);
    }
}

async function showOfflineData() {
    try {
        const db = await openDB();
        if (!db) return;
        const tx = db.transaction('flats', 'readonly');
        const store = tx.objectStore('flats');
        const flats = await store.getAll();
        if (flats && flats.length > 0) {
            currentFlats = flats;
            document.getElementById('flatCount').textContent = flats.length;
            renderFlats(flats);
            const flatsContainer = document.getElementById('flatsList');
            if (flatsContainer) {
                flatsContainer.insertAdjacentHTML('beforebegin', 
                    '<div style="background:#fef3c7; padding:10px; border-radius:8px; margin-bottom:10px;">📡 Нет соединения. Показаны сохранённые квартиры.</div>');
            }
        } else {
            document.getElementById('flatsList').innerHTML = '<div class="loading">Нет соединения и нет сохранённых данных</div>';
        }
    } catch (error) {
        console.error('Ошибка загрузки офлайн-данных:', error);
    }
}

function openDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('RentalApp', 2);
        request.onerror = () => {
            console.error('IndexedDB ошибка:', request.error);
            reject(request.error);
        };
        request.onsuccess = () => resolve(request.result);
        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains('flats')) {
                db.createObjectStore('flats', { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains('pendingBookings')) {
                db.createObjectStore('pendingBookings', { keyPath: 'id', autoIncrement: true });
            }
        };
    });
}

function updateOnlineStatus() {
    if (navigator.onLine) {
        document.body.classList.remove('offline');
        loadCities();
    } else {
        document.body.classList.add('offline');
    }
}

function setupProfileButton() {
    const profileBtn = document.getElementById('profileBtn');
    if (profileBtn) {
        profileBtn.onclick = showProfile;
    }
}

// Глобальная функция для карты
window.showFlatDetails = showFlatDetails;
window.showQRFull = showQRFull;
window.downloadQR = downloadQR;