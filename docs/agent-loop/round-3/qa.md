# QA — круг 3, попытка 1

Проверены правки `e6fc788..HEAD`: `9db26ba`, `bad2afe`, `df61914`, `3dc748c` (12 файлов, +745 −56). Каждому пункту, отмеченному `fixed`, соответствует правка в коде (`app/page.tsx`, `app/result/page.tsx`, `lib/resume-format.ts`, `lib/session.ts`, `lib/i18n.ts`) и тест в `tests/e2e/fixes-r3.spec.ts`. Пунктов «fixed без кода» нет.

Сервер :3000 не трогал (до и после проверки отвечает 200). Свои проверки шли на :3171 (Playwright) и :3172 (`LLM_MOCK=1`, `NEXT_DIST_DIR=.next-qa`), оба остановлены. `tsconfig.json`, который переписал `next dev` (см. R3-08), восстановлен до HEAD.

## Проверки (вывод как есть)

| Проверка | Результат |
|---|---|
| `npx tsc --noEmit` | exit 0, ошибок нет |
| `npm run lint` | `✔ No ESLint warnings or errors` |
| `E2E_PORT=3171 E2E_DIST_DIR=.next-qa PW_CHROMIUM_PATH=… npx playwright test --trace off` | **138 passed (3.2m)**, 0 failed |
| `next build` в копии HEAD (`git archive`, без `NEXT_DIST_DIR`) | exit 0; `/` 4.8 kB, `/result` 10.6 kB; в `.next/server/app/api/export/route.js.nft.json` есть `lib/fonts/LiberationSans-{Regular,Bold}.ttf` и `LICENSE-OFL.txt`; tsconfig в копии не изменён |
| `NEXT_DIST_DIR=.next-qa next build` в копии | exit 0; при `output: 'export'` в `.next-qa` попадает статический экспорт, сама сборка идёт в `.next` (R3-08) |
| journey `aliya-young / young-smm-junior / docx / mobile / ru` | ok, 13 шагов, без горизонтальной прокрутки, 0 ошибок консоли и страницы, PDF и DOCX: 27 фактов, потерь 0 |
| journey `aliya-young / young-data-intern / pdf / desktop / en` | ok, 13 шагов, потерь фактов 0 |
| journey `viktor-senior / senior-logistics-head-ru / pdf / desktop / ru` | ok, 13 шагов, 30 фактов, потерь 0 |
| journey `viktor-senior / senior-logistics-head-ru / docx / mobile / en` | ok, 13 шагов, потерь 0 |

Отчёты journey лежат в `docs/agent-loop/runs/round-3/qa-journey-*`, сценарии QA — в `docs/agent-loop/runs/round-3/qa-scen/` (`log.txt`, скриншоты).

## Вердикты

| ID | Вердикт | Доказательство |
|---|---|---|
| R2-11 | verified | [F] desktop: «исходное» выбрано, поверх вставлено резюме Виктора → `reuse-notice` 0, в результате «Виктор Петренко», «+7 900 000 00 00» (контакты Алии не подставлены). e2e R2-11 ×2 |
| R2-12 | **reopened (P2)** | [A] desktop и mobile: r1 телефон исправлен на «+7 700 111 22 33» → r2 перенесён → снова «Под другую вакансию» без правок → r3 **«+7 700 000 00 00»** (`A-*-r3-phone.png`). На главной при этом только «Ваше резюме уже загружено». Причина: `contactsDiffer` сравнивает с контактами результата №2, куда они уже подставлены. Отличий нет, `reuseChoice` не создаётся, и ИИ снова берёт контакты из исходного текста. Тест `fixes-r3 R2-12` закрепляет это поведение (`второй круг … toHaveValue('+7 700 000 00 00')`). [B] desktop и mobile: режим «текст», «Исходное резюме», пользователь на главной сам меняет e-mail в тексте на `home-typed@mail.test`, а в результате стоит `editor@mail.test` из прошлого редактора. Это подмена того, что пользователь ввёл последним. [C] Если правили только «Профиль», `reuseChoice.contacts` нет, то есть без правок контактов подстановки нет |
| R2-13 | verified | [D] Pixel 7: панель в поле зрения, на 0:05 активен этап 2 (`D-mobile-loading.png`). Порядок этапов совпадает с `lib/pipeline.ts` (резюме → вакансия → gap → адаптация → оценка/шансы). «Около минуты» подано как оценка («может занять»), «этапы показаны примерно» написано прямо, это честно. `beforeunload`: во время загрузки reload вызывает диалог. После результата reload, «Под другую вакансию», «Назад» и переход на `/` дают 0 диалогов, после ошибки сервера тоже 0. Реальное время на ключе не измерено |
| R2-14 | verified | ru/en, desktop и mobile: 3 пункта по 2–3 строки (`T-*`). «Не храним резюме» уточнено строкой «на нашем сервере резюме не сохраняется»: в `app/api` и `lib` нет логов текста резюме, в localStorage только `lang`, `usage`, `tutorialSeen`. sessionStorage вкладки (`homeDraft`, `sourceResume`, `pipelineResult`, `editedResume`) раскрыт под «Подробнее» («Результат хранится только в этой вкладке»). Заголовок в заблуждение не вводит. Замечание по п.1: R3-06 |
| R2-15 | verified | e2e R2-15 ×2 (нет «Профиль» и заголовков в `compare-added`, нет тройных переводов строк, «с правками» только после правки), unit R2-15/R3-05 |
| R3-01 | verified | e2e R3-01 ×2 (высота по тексту, Enter не разрывает, `getByLabel`), `G-mobile-education.png` |
| R3-02 | verified | e2e R3-02 ×2 (края `disabled`, aria-label «Переместить выше: …», порядок после reload) |
| R3-03 | verified | [G] mobile: панель внизу (y 774–839), плашка «Вернуть» над ней (y 699–743), перекрытия нет (`G-mobile-sticky-undo.png`). Внизу страницы панель не закрывает контент. На desktop скрыта (e2e) |
| R3-04 | verified | подсказка прямо над «Добавить опыт» (`G-mobile-sticky-undo.png`), 4 языка (e2e) |
| R3-05 | verified | e2e R3-05 на `viktor-senior.pdf` ×2: показ = `tidySourceText(raw)`, нет оборванных строк перед строчной буквой. Исходный `sourceResume` не меняется |

## Код-ревью

- Ошибки: при `data.error` и исключении `finally` снимает `loading`, вместе с ним снимаются `beforeunload` и таймер. Утечек интервала и слушателя нет.
- Утечки данных резюме: новых `console.*`, сторонних запросов и записей в localStorage нет. Контакты переносятся только внутри sessionStorage вкладки.
- Типы: `ReuseChoice.contacts?: ContactInfo`, `ExportWhere`. `tsc` чистый.
- Доступность: `role=status` + `aria-live=polite` у панели, счётчик времени `aria-live=off` (не зачитывается каждую секунду), `aria-current=step`, у «Выше»/«Ниже» есть aria-label, у учебного заведения `htmlFor`. Минус: контраст ещё не начатых этапов около 3.9:1 (R3-07).
- Vercel и обычная сборка: без `NEXT_DIST_DIR` всё по-прежнему (`.next`, шрифты в трассировке). `outputFileTracingIncludes` от `distDir` не зависит.

## Новые проблемы (источник QA)

| ID | P | Кратко |
|---|---|---|
| R3-06 | P3 | «Всё новое — на виду» — абсолютное обещание: подсвечиваются только новые слова, и только в свёрнутом сравнении |
| R3-07 | P3 | Контраст ещё не начатых этапов на экране ожидания около 3.9:1 < 4.5:1 |
| R3-08 | P3 | `NEXT_DIST_DIR`/`E2E_DIST_DIR` с любой папкой, кроме `.next-e2e`, переписывает отслеживаемый `tsconfig.json`. При `next build` + `output: export` distDir — папка экспорта, а не сборки |

Возвращено: R2-12 (P2, reopened). Новых P0–P2 нет.

ВЕРДИКТ: ВЕРНУТЬ ПРОГРАММИСТУ
