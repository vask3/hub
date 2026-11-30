# 02 — Услуги

Пълен списък с това, което се стига през `hub.vasko.blog`.

| Услуга | По път | По поддомейн | Какво е |
|---|---|---|---|
| `webinar` | `hub.vasko.blog/webinar/` | `webinar.hub.vasko.blog` | Уебинари |
| `stream` | `hub.vasko.blog/stream/` | `stream.hub.vasko.blog` | Видео на живо |
| `blog` | `hub.vasko.blog/blog/` | `blog.hub.vasko.blog` | Блогът |
| `drop` | `hub.vasko.blog/drop/` | `drop.hub.vasko.blog` | Споделяне на файлове |
| `solve` | `hub.vasko.blog/solve/` | `solve.hub.vasko.blog` | Solve |
| `api` | `hub.vasko.blog/api/` | `api.hub.vasko.blog` | Основен API |

## Примери

**Уебинар:**

```
https://hub.vasko.blog/webinar/room/42
```

**Видео на живо:**

```
https://hub.vasko.blog/stream/live
```

**Файл:**

```
https://hub.vasko.blog/drop/a1b2c3
```

## Служебни адреси

| Адрес | Връща |
|---|---|
| `https://hub.vasko.blog/` | списък с услугите |
| `https://hub.vasko.blog/_health` | дали системата работи |
| `https://hub.vasko.blog/_routes` | технически списък с маршрутите |

## Ако услуга не се отваря

Ако видиш `404` — услугата или не съществува, или не е публично достъпна през `hub.vasko.blog`. Опитай директния ѝ адрес.

Ако видиш `502` — услугата е временно недостъпна. Пробвай отново след минута.

→ [04 — Грешки](04-errors.md)

## Следваща стъпка

→ [03 — Как се използва](03-usage.md)

