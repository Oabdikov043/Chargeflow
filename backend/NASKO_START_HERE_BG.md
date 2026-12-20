# За Маско – как да предадеш коригираната част

1. Разархивирай ZIP-а. Това е **самостоятелният модул на Маско**, не целият ChargeFlow Backend.
2. Отвори папката `ev-charging-backend` във VS Code (`File → Open Folder`).
3. Провери промените в `routes/site.js`, `routes/power.js`, `routes/chargePoints.js`, `middleware/auth.js` и `sql/schema.sql`.
4. Стартирай PostgreSQL и изпълни SQL в **нова тестова база**. Ако вече имаш реална база, НЕ изтривай таблици и НЕ приемай, че `ON CONFLICT DO NOTHING` обновява стария seed.
5. Копирай `.env.example` в `.env` и задай локалната парола и случаен JWT секрет. Не качвай `.env` в GitHub.
6. В терминала: `npm install`, `npm test`, `npm run dev`. Провери `http://localhost:5000/api/health`.
7. В общия GitHub репозиторий превключи на `team/masko` и копирай/сравни **само файловете от твоя модул**, без да изтриваш файловете на Виктор, Манол или Димитър.
8. `git status`; `git add <конкретните променени файлове>`; `git commit -m "CF-06: Align site and charger power APIs with ChargeFlow SRS"`; `git push origin team/masko`.
9. Отвори PR от `team/masko` към `main`, екипът преглежда разликите, после merge. Не прави force push.

## Важни ограничения
- `current_limit_kw` е максимален индивидуален лимит. Planner трябва самостоятелно да гарантира общото 30/20 kW ограничение във всеки 15-минутен интервал.
- `replan_required` е сигнал, но не извиква реално Planner. Свързването се прави при интеграцията с кода на Манол.
- OCPP, заявки, сесии, отчети и Planner **не са включени**.
- `npm test` съдържа статични regression проверки. Изискват се и тестове с PostgreSQL + API преди защита.
- Този ZIP е за review и commit от Маско; не заменя директно общия `backend` без проверка на конфликтите.
