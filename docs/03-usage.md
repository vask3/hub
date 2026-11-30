# 03 — Как се използва

## В браузър

Просто отвори адреса:

```
https://hub.vasko.blog
```

Оттам нататък навигираш нормално — всичко работи както при директния адрес на услугата.

## С `curl`

```bash
curl https://hub.vasko.blog/webinar/
```

С параметри:

```bash
curl "https://hub.vasko.blog/api/items?limit=10"
```

С тяло (POST):

```bash
curl -X POST https://hub.vasko.blog/api/items \
  -H "Content-Type: application/json" \
  -d '{"name":"test"}'
```

## От JavaScript

```js
const res = await fetch("https://hub.vasko.blog/api/items");
const data = await res.json();
```

С тяло:

```js
await fetch("https://hub.vasko.blog/api/items", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ name: "test" }),
});
```

## WebSocket

Работи директно — същият адрес, само схемата е `wss://`:

```js
const ws = new WebSocket("wss://hub.vasko.blog/stream/live");
```

## Какво се запазва

Всичко, което изпратиш, пристига до услугата непроменено:

- методът (`GET`, `POST`, `PUT`, `DELETE`…)
- тялото на заявката
- параметрите след `?`
- всички хедъри, които си сложил

## Допълнителни хедъри

Услугата вижда още няколко хедъра, които ѝ казват откъде идва заявката:

| Хедър | Значение |
|---|---|
| `X-Forwarded-Host` | адресът, който клиентът е отворил |
| `X-Forwarded-Proto` | `https` |
| `X-Forwarded-For` | IP на клиента |
| `X-Real-IP` | IP на клиента |
| `X-Router-Service` | името на услугата |

## CORS

Ако правиш заявки от браузър към друг домейн, виж дали услугата връща `Access-Control-Allow-Origin`. Ако липсва — кажи кой домейн ти трябва.

## Следваща стъпка

→ [04 — Грешки](04-errors.md)
