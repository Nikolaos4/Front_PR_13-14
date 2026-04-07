// ========== Элементы DOM ==========
const contentDiv = document.getElementById('app-content');
const homeBtn = document.getElementById('home-btn');
const aboutBtn = document.getElementById('about-btn');
const socket = io('http://localhost:3001');

// ========== Навигация (App Shell) ==========
function setActiveButton(activeId) {
    [homeBtn, aboutBtn].forEach(btn => btn.classList.remove('active'));
    document.getElementById(activeId).classList.add('active');
}

async function loadContent(page) {
    try {
        const response = await fetch(`/content/${page}.html`);
        const html = await response.text();
        contentDiv.innerHTML = html;

        if (page === 'home') {
            initNotes();
        }
    } catch (err) {
        contentDiv.innerHTML = `<p class="is-center text-error">Ошибка загрузки страницы.</p>`;
        console.error(err);
    }
}

homeBtn.addEventListener('click', () => {
    setActiveButton('home-btn');
    loadContent('home');
});

aboutBtn.addEventListener('click', () => {
    setActiveButton('about-btn');
    loadContent('about');
});

loadContent('home');

// ========== Работа с заметками (с поддержкой id) ==========
function loadNotes() {
    let notes = JSON.parse(localStorage.getItem('notes') || '[]');
    if (notes.length > 0 && typeof notes[0] === 'string') {
        notes = notes.map((text, index) => ({
            id: Date.now() + index,   // генерируем уникальный id
            text: text
        }));
        localStorage.setItem('notes', JSON.stringify(notes));
    }
    
    const list = document.getElementById('notes-list');
    if (list) {
        if (notes.length === 0) {
            list.innerHTML = '<li class="card" style="text-align: center; padding: 1rem;">Нет заметок</li>';
            return;
        }
        list.innerHTML = notes.map(note => `
            <li class="card" style="margin-bottom: 0.5rem; padding: 0.5rem; display: flex; justify-content: space-between; align-items: center;">
                <span>${escapeHtml(note.text)}</span>
                <button class="delete-note" data-id="${note.id}" style="background: none; border: none; color: red; font-size: 1.2rem; cursor: pointer;">✖</button>
            </li>
        `).join('');

        // Назначаем обработчики на кнопки удаления
        document.querySelectorAll('.delete-note').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = parseInt(btn.getAttribute('data-id'));
                deleteNote(id);
            });
        });
    } else {
        console.warn('Элемент #notes-list не найден в DOM');
    }
}
// Простая защита от XSS (экранирование HTML)
function escapeHtml(str) {
    return str.replace(/[&<>]/g, function(m) {
        if (m === '&') return '&amp;';
        if (m === '<') return '&lt;';
        if (m === '>') return '&gt;';
        return m;
    });
}

function addNote(text) {
    const notes = JSON.parse(localStorage.getItem('notes') || '[]');
    const newNote = {
        id: Date.now(),
        text: text
    };
    notes.push(newNote);
    localStorage.setItem('notes', JSON.stringify(notes));
    loadNotes();
    // Уведомляем сервер о новой заметке
    socket.emit('newTask', newNote);
}

function deleteNote(id) {
    let notes = JSON.parse(localStorage.getItem('notes') || '[]');
    notes = notes.filter(note => note.id !== id);
    localStorage.setItem('notes', JSON.stringify(notes));
    loadNotes();
    // Уведомляем сервер об удалении заметки
    socket.emit('deleteTask', id);
}

function initNotes() {
    const form = document.getElementById('note-form');
    const input = document.getElementById('note-input');
    if (!form || !input) return;

    form.addEventListener('submit', (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (text) {
            addNote(text);
            input.value = '';
        }
    });
    loadNotes();
}

// ========== WebSocket: синхронизация с другими клиентами ==========
socket.on('taskAdded', (task) => {
    console.log('Новая задача от другого клиента:', task);
    const notes = JSON.parse(localStorage.getItem('notes') || '[]');
    // Проверяем, нет ли уже такой заметки (по id)
    if (!notes.some(n => n.id === task.id)) {
        notes.push(task);
        localStorage.setItem('notes', JSON.stringify(notes));
        loadNotes();
    }
    // Показываем всплывающее уведомление в интерфейсе
    showNotification(`Новая задача: ${task.text}`);
});

socket.on('taskDeleted', (taskId) => {
    console.log('Удалена задача с id:', taskId);
    let notes = JSON.parse(localStorage.getItem('notes') || '[]');
    const newNotes = notes.filter(n => n.id !== taskId);
    if (newNotes.length !== notes.length) {
        localStorage.setItem('notes', JSON.stringify(newNotes));
        loadNotes();
        showNotification(`Задача удалена`);
    }
});

function showNotification(message) {
    const notification = document.createElement('div');
    notification.textContent = message;
    notification.style.cssText = `
        position: fixed; top: 10px; right: 10px;
        background: #4285f4; color: white; padding: 1rem;
        border-radius: 5px; z-index: 1000;
    `;
    document.body.appendChild(notification);
    setTimeout(() => notification.remove(), 3000);
}

// ========== Service Worker и Push-уведомления ==========
if ('serviceWorker' in navigator) {
    window.addEventListener('load', async () => {
        try {
            const reg = await navigator.serviceWorker.register('/sw.js');
            console.log('SW registered');

            const enableBtn = document.getElementById('enable-push');
            const disableBtn = document.getElementById('disable-push');

            if (enableBtn && disableBtn) {
                const subscription = await reg.pushManager.getSubscription();
                if (subscription) {
                    enableBtn.style.display = 'none';
                    disableBtn.style.display = 'inline-block';
                }

                enableBtn.addEventListener('click', async () => {
                    if (Notification.permission === 'denied') {
                        alert('Уведомления запрещены. Разрешите их в настройках браузера.');
                        return;
                    }
                    if (Notification.permission === 'default') {
                        const permission = await Notification.requestPermission();
                        if (permission !== 'granted') {
                            alert('Необходимо разрешить уведомления.');
                            return;
                        }
                    }
                    await subscribeToPush();
                    enableBtn.style.display = 'none';
                    disableBtn.style.display = 'inline-block';
                });

                disableBtn.addEventListener('click', async () => {
                    await unsubscribeFromPush();
                    disableBtn.style.display = 'none';
                    enableBtn.style.display = 'inline-block';
                });
            }
        } catch (err) {
            console.log('SW registration failed:', err);
        }
    });
}

function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding).replace(/\-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
}

async function subscribeToPush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    try {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array('BMrWAfmqgXwqtK9FCiMQslGrIZ-NKC4DIPwT4oDd0LiNpriUSt5_GlqR_eDFzhbPD2F8_KUCYRzv_49cezdPCGA')
        });
        await fetch('http://localhost:3001/subscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(subscription)
        });
        console.log('Подписка на push отправлена');
    } catch (err) {
        console.error('Ошибка подписки на push:', err);
    }
}

async function unsubscribeFromPush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) {
        await fetch('http://localhost:3001/unsubscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint: subscription.endpoint })
        });
        await subscription.unsubscribe();
        console.log('Отписка выполнена');
    }
}