# Changelog

## [1.3.0](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/compare/v1.2.0...v1.3.0) (2026-11-28)


### Features

* распознавать implement-spec без слеша и дать агенту час ([#19](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/issues/19)) ([c2d10f6](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/commit/c2d10f6a42dd0deccaa0d4a83d60ed653af97b8f))
* редактирование типа встречи ([#3](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/issues/3)) ([#21](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/issues/21)) ([78d049d](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/commit/78d049d6906e6abd36d82a35c03a57ef083aaf90))


### Bug Fixes

* исправить ссылку на логи и причину отмены в отчёте агента ([#24](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/issues/24)) ([dfa3463](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/commit/dfa34639c13e4fe38027c4f4f39f9e4597e033af))
* не считать пропущенные тесты успешной браузерной проверкой ([#28](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/issues/28)) ([c5c5ce9](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/commit/c5c5ce944ae457fc02a07a977dd719caa253f6e8))
* разрешить отчёту агента комментировать PR ([#25](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/issues/25)) ([0d5079c](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/commit/0d5079ca5e119c5274ca270ae634e7931d95e29b))

## [1.2.0](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/compare/v1.1.0...v1.2.0) (2026-11-28)


### Features

* сохранять контрольные точки implement-spec ([#17](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/issues/17)) ([3f5eb1c](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/commit/3f5eb1ccb2cc8f2d85457db7cb1eee4c77e5e88a))


### Bug Fixes

* исключить зависимости из коммитов ([#13](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/issues/13)) ([dfe3af4](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/commit/dfe3af4b19a0085a5d6fa136e13391492b6213f7))

## [1.1.0](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/compare/v1.0.0...v1.1.0) (2026-11-28)


### Features

* add automatic issue triage ([d5485b6](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/commit/d5485b6628ffabd6a2bfcabc0eddfb4b27629194))
* использовать LiteLLM в GitHub Actions ([#1](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/issues/1)) ([f11cf3d](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/commit/f11cf3ded65958989c68c2b4411959adf4c28422))


### Bug Fixes

* prevent OpenCode permission prompt in CI ([489c59f](https://github.com/AndreyPlotnikov/ai-for-developers-project-387/commit/489c59f65620516193bc8926df807e03dd4d2e2f))

## 1.0.0 (2026-11-14)


### Features

* add home page ([2f44a19](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/commit/2f44a190daf21211a79a31ab9175e5c00c1eea23))
* add meeting type creation and catalog ([e40c6b5](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/commit/e40c6b532a5c3fa0754577f9d3f1b244d1638936)), closes [#14](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/issues/14)
* add working-hours booking calendar ([#16](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/issues/16)) ([95ffa10](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/commit/95ffa101ffa29e3cb5126eff479785b78172de4c))
* **backend:** add Hono skeleton with TypeSpec and Orval ([a6745e7](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/commit/a6745e72f555f8ffa3c6518313410468ca0ccdbb))
* confirm guest bookings and resolve slot conflicts ([#17](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/issues/17)) ([7798036](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/commit/7798036f9634940bfda8e4cf6bf8e7a623b5948d))
* **frontend:** add Mantine application skeleton ([78c3bef](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/commit/78c3bef2024249e899bc5a7c75dbfd56461af921))
* package the calendar in a persistent Docker image ([#20](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/issues/20)) ([64bf7fd](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/commit/64bf7fd2f6555821b04d711aeb463286f76eb545))
* recover guest booking attempts after connection loss ([#19](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/issues/19)) ([94c53ef](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/commit/94c53ef534602e67669ff49408d3aed00fcc7b13))
* recover meeting type creation attempts ([#15](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/issues/15)) ([a4c096e](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/commit/a4c096e664834f4ad390455cef5cf446d7e085ac))
* show upcoming meetings to the calendar owner ([#18](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/issues/18)) ([b59897d](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/commit/b59897dec832275743794cea31098094b6505c8c))
* календарь бронирования и подготовка релизов ([c352c68](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/commit/c352c68647983136853c35614e6f1a025151361e))


### Bug Fixes

* align visible and accessible calendar labels ([#16](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/issues/16)) ([8dc4d4f](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/commit/8dc4d4f753cc96c6a1d82e74f415d7100f0454d9))
* preserve calendar selection and pending bookings ([#16](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/issues/16), [#17](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/issues/17), [#19](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/issues/19)) ([1cfab71](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/commit/1cfab7150e8e4e5a8b14959d9eccc3894350d49a))
* validate booking email against the API contract ([#17](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/issues/17)) ([19a8a01](https://github.com/AndreyPlotnikov/ai-for-developers-project-386/commit/19a8a0143a1e900f1b8fbd073ac0c8763fb325f6))
