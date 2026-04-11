const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const webpush = require('web-push');
const bodyParser = require('body-parser');
const cors = require('cors');

// VAPID ключи (должны совпадать с ключами в app.js)
const vapidPublicKey = 'BMrWAfmqgXwqtK9FCiMQslGrIZ-NKC4DIPwT4oDd0LiNpriUSt5_GlqR_eDFzhbPD2F8_KUCYRzv_49cezdPCGA';
const vapidPrivateKey = '9ujuTHM2NOtZJ8BlL_g3LG03wd3b_nAv3QN0kVVnfWg';

console.log('Публичный ключ (первые 20 символов):', vapidPublicKey.substring(0, 20));
console.log('Приватный ключ (первые 20 символов):', vapidPrivateKey.substring(0, 20));

webpush.setVapidDetails(
    'mailto:nickanikanov12@gmail.com',
    vapidPublicKey,
    vapidPrivateKey
);

const app = express();
app.use(cors());
app.use(bodyParser.json());

let subscriptions = [];

// Хранилище активных напоминаний
// Ключ: id заметки (число), значение: { timeoutId, text, reminderTime, deleteTimeoutId }
const reminders = new Map();

const server = http.createServer(app);
const io = socketIo(server, {
    cors: { origin: "*", methods: ["GET", "POST"] }
});

io.on('connection', (socket) => {
    console.log('Клиент подключён:', socket.id);

    socket.on('newTask', (task) => {
        io.emit('taskAdded', task);
        const payload = JSON.stringify({ title: 'Новая задача', body: task.text });
        subscriptions.forEach(sub => {
            webpush.sendNotification(sub, payload).catch(err => console.error('Push error:', err));
        });
    });

    socket.on('deleteTask', (taskId) => {
        io.emit('taskDeleted', taskId);
        const payload = JSON.stringify({ title: 'Задача удалена', body: `Задача с id ${taskId} удалена` });
        subscriptions.forEach(sub => {
            webpush.sendNotification(sub, payload).catch(err => console.error('Push delete error:', err));
        });
    });

    // Обработка заметки с напоминанием
    socket.on('newReminder', (reminder) => {
        const { id, text, reminderTime } = reminder;
        const delay = reminderTime - Date.now();
        if (delay <= 0) {
            console.log(`Напоминание ${id} уже в прошлом, игнорируем`);
            return;
        }

        const sendNotification = () => {
            const payload = JSON.stringify({
                title: '!!! Напоминание',
                body: text,
                reminderId: id
            });
            subscriptions.forEach(sub => {
                webpush.sendNotification(sub, payload).catch(err => console.error('Push error:', err));
            });
            console.log(`Напоминание ${id} отправлено`);

            // Через 60 секунд удаляем запись, если она не была отложена
            const deleteTimeoutId = setTimeout(() => {
                if (reminders.has(id)) {
                    reminders.delete(id);
                    console.log(`Напоминание ${id} удалено по таймауту (не отложено)`);
                }
            }, 60000); // 60 секунд

            // Обновляем запись: основной таймер больше не нужен, сохраняем deleteTimeoutId
            const existing = reminders.get(id);
            if (existing) {
                existing.timeoutId = null;
                existing.deleteTimeoutId = deleteTimeoutId;
            }
        };

        const timeoutId = setTimeout(sendNotification, delay);
        reminders.set(id, {
            timeoutId: timeoutId,
            text: text,
            reminderTime: reminderTime,
            deleteTimeoutId: null
        });
        console.log(`Напоминание ${id} запланировано на ${new Date(reminderTime).toLocaleString()}`);
    });

    socket.on('disconnect', () => {
        console.log('Клиент отключён:', socket.id);
    });
});

app.post('/subscribe', (req, res) => {
    subscriptions.push(req.body);
    console.log('Подписка добавлена, всего подписок:', subscriptions.length);
    res.status(201).json({ message: 'Подписка сохранена' });
});

app.post('/unsubscribe', (req, res) => {
    const { endpoint } = req.body;
    subscriptions = subscriptions.filter(sub => sub.endpoint !== endpoint);
    console.log('Подписка удалена, осталось:', subscriptions.length);
    res.status(200).json({ message: 'Подписка удалена' });
});

// Эндпоинт для откладывания напоминания на 5 минут
app.post('/snooze', (req, res) => {
    const reminderId = parseInt(req.query.reminderId, 10);
    if (!reminderId || !reminders.has(reminderId)) {
        return res.status(404).json({ error: 'Reminder not found' });
    }

    const reminder = reminders.get(reminderId);
    // Отменяем существующий таймер отправки (если ещё не сработал)
    if (reminder.timeoutId) {
        clearTimeout(reminder.timeoutId);
    }
    // Отменяем таймер автоматического удаления (если был)
    if (reminder.deleteTimeoutId) {
        clearTimeout(reminder.deleteTimeoutId);
    }

    // Устанавливаем новый таймер через 5 минут
    const newDelay = 5 * 60 * 1000;
    const newTimeoutId = setTimeout(() => {
        const payload = JSON.stringify({
            title: 'Напоминание отложено',
            body: reminder.text,
            reminderId: reminderId
        });
        subscriptions.forEach(sub => {
            webpush.sendNotification(sub, payload).catch(err => console.error('Push error:', err));
        });
        // После отправки отложенного напоминания удаляем запись
        reminders.delete(reminderId);
        console.log(`Отложенное напоминание ${reminderId} отправлено и удалено`);
    }, newDelay);

    // Обновляем запись
    reminders.set(reminderId, {
        timeoutId: newTimeoutId,
        text: reminder.text,
        reminderTime: Date.now() + newDelay,
        deleteTimeoutId: null
    });

    console.log(`Напоминание ${reminderId} отложено на 5 минут`);
    res.status(200).json({ message: 'Reminder snoozed for 5 minutes' });
});

const PORT = 3001;
server.listen(PORT, () => {
    console.log(`Сервер запущен на http://localhost:${PORT}`);
});