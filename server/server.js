const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const webpush = require('web-push');
const bodyParser = require('body-parser');
const cors = require('cors');

// VAPID ключи (убедитесь, что они точно такие же, как в app.js)
const vapidPublicKey = 'BMrWAfmqgXwqtK9FCiMQslGrIZ-NKC4DIPwT4oDd0LiNpriUSt5_GlqR_eDFzhbPD2F8_KUCYRzv_49cezdPCGA';
const vapidPrivateKey = '9ujuTHM2NOtZJ8BlL_g3LG03wd3b_nAv3QN0kVVnfWg';

// Проверка, что ключи не пустые
console.log('Публичный ключ (первые 20 символов):', vapidPublicKey.substring(0, 20));
console.log('Приватный ключ (первые 20 символов):', vapidPrivateKey.substring(0, 20));

// Устанавливаем VAPID детали
webpush.setVapidDetails(
    'mailto:nickanikanov12@gmail.com',
    vapidPublicKey,
    vapidPrivateKey
);

const app = express();
app.use(cors());
app.use(bodyParser.json());

let subscriptions = [];

const server = http.createServer(app);
const io = socketIo(server, {
    cors: { origin: "*", methods: ["GET", "POST"] }
});

io.on('connection', (socket) => {
    console.log('Клиент подключён:', socket.id);

    socket.on('newTask', (task) => {
        io.emit('taskAdded', task);
        const payload = JSON.stringify({
            title: 'Новая задача',
            body: task.text
        });
        subscriptions.forEach(sub => {
            webpush.sendNotification(sub, payload).catch(err => console.error('Push error:', err));
        });
    });

    socket.on('deleteTask', (taskId) => {
        io.emit('taskDeleted', taskId);
        const payload = JSON.stringify({
            title: 'Задача удалена',
            body: `Задача с id ${taskId} удалена`
        });
        subscriptions.forEach(sub => {
            webpush.sendNotification(sub, payload).catch(err => console.error('Push delete error:', err));
        });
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

const PORT = 3001;
server.listen(PORT, () => {
    console.log(`Сервер запущен на http://localhost:${PORT}`);
});