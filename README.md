# Niimbot Bridge

Печать на этикеточных принтерах **NIIMBOT** из любых программ Windows (**Billz, Word, Excel** и других) по **Bluetooth** или **USB-кабелю**.

Обычно NIIMBOT печатает только из своего приложения. Niimbot Bridge добавляет в Windows обычный принтер, например «Niimbot B21 Pro (Bluetooth)». Его можно выбрать в окне печати любой программы, и этикетка напечатается на NIIMBOT.

> **Статус: ранняя версия.** Код собран и проверен автотестами, но на настоящем принтере и на Windows ещё не запускался. Порядок проверки описан в [docs/ROADMAP.md](docs/ROADMAP.md).
Планирую проверить печать этикетки из Word на NIIMBOT B21 Pro по Bluetooth.
---

## Сначала: официальный драйвер (USB)

У NIIMBOT есть официальный Windows-драйвер для многих моделей, **но только для USB-кабеля**. Если вам достаточно USB, сначала попробуйте его: инструкция в [docs/official-driver.md](docs/official-driver.md).

Этот проект нужен, когда:

- принтер должен печатать **по Bluetooth**, без кабеля;
- у модели **нет** официального драйвера;
- официальный драйвер не подходит для вашей программы.

## Как это работает

```
 Billz / Word / Excel
        │  обычная печать на принтер «Niimbot B21 Pro (Bluetooth)»
        ▼
 Виртуальный принтер Windows
 (встроенный PostScript-драйвер, сохраняет задание в файл C:\ProgramData\NiimbotBridge\spool\b21pro-ble.ps)
        │
        ▼
 Niimbot Bridge (эта программа, работает в фоне)
   1. Ghostscript превращает задание в картинку с разрешением принтера (203 или 300 dpi)
   2. картинка подгоняется под ширину головки и становится чёрно-белой
   3. библиотека niimbluelib отправляет её на принтер
        │  Bluetooth или USB
        ▼
 NIIMBOT
```

Имя файла задания (`b21pro-ble.ps`) совпадает с `id` принтера в `config.json`, так мост понимает, на какой NIIMBOT печатать. Можно подключить сразу несколько принтеров.

## Поддерживаемые модели

| Модель | dpi | Ширина головки | Задача печати | Проверено сообществом | Офиц. драйвер (USB) |
|---|---|---|---|---|---|
| B1 | 203 | 384 px (48 мм) | B1 | да | есть |
| B1 Pro | 300 | 567 px (48 мм) | D110M_V4 | да | есть |
| B21 Pro | 300 | 591 px (50 мм) | D110M_V4 | да | есть |
| B2 Pro | 300 | 567 px | D110M_V4 | нет | есть |
| B3S_P | 203 | 576 px (72 мм) | B1 | да | есть |
| B31 | 203 | 600 px (75 мм) | B1 | нет | есть |
| K3 / K3_W | 203 | 640 px (80 мм) | B1 | нет | есть |
| M2 (M2_H) | 300 | 567 px (48 мм) | B1 | да | есть |

«Проверено сообществом» значит, что другие пользователи библиотеки [niimbluelib](https://github.com/MultiMote/niimbluelib/issues/1) сообщали о рабочей печати. Для остальных моделей задачу печати придётся подобрать на настоящем принтере: см. `printTask` ниже.

Маленькие модели (D11_H, D110_M, D101, N1, H1) запланированы на следующий этап.

## Что нужно

- Windows 10 или 11 (64 бит).
- [Node.js](https://nodejs.org/) 22 LTS или новее.
- [Ghostscript](https://ghostscript.com/releases/gsdnld.html), бесплатный, «AGPL Release», Windows 64 bit. Мост находит его сам.
- Для Bluetooth: встроенный Bluetooth или USB-адаптер Bluetooth 4.0+ (BLE).
- Для сборки модуля Bluetooth (так требует библиотека niimblue-node): [Visual Studio Build Tools](https://visualstudio.microsoft.com/downloads/?q=build+tools) с компонентом «Разработка классических приложений на C++» (Windows SDK 22000+), и Python 3.

## Установка

Все команды выполняются в папке проекта.

**1. Скачать и собрать**

```powershell
git clone https://github.com/xingcyber/labelix-niimbot.git
cd labelix-niimbot
npm install
npm run build
```

**2. Настройки.** Скопируйте `config.example.json` в `config.json` и впишите свои принтеры (см. «Настройки» ниже).

**3. Найти принтер**

```powershell
npm run cli -- scan -t ble       # Bluetooth: покажет адрес и имя, например B21_PRO-1A2B3C4D
npm run cli -- scan -t serial    # USB: покажет COM-порт, например COM5
```

Перед поиском по Bluetooth **отключите принтер от телефона**: он принимает только одно подключение.

**4. Тестовая этикетка**

```powershell
npm run cli -- test-label -p b21pro-ble
npm run cli -- test-label -p b21pro-ble --dry-run     # без печати, картинка сохранится в папку preview
```

**5. Установить виртуальные принтеры.** Откройте PowerShell **от имени администратора**:

```powershell
powershell -ExecutionPolicy Bypass -File windows\install.ps1 -AutoStart
```

Скрипт создаст принтеры из `config.json`, добавит размеры бумаги «Niimbot 50x30», «Niimbot 40x30» и т. д., а с ключом `-AutoStart` включит запуск моста при входе в Windows.

**6. Запустить мост** (если не включали автозапуск):

```powershell
npm start
```

## Печать

**Word.** Файл → Печать → принтер «Niimbot …». Макет → Размер → «Niimbot 50x30» (или размер вашей этикетки). Поля → Настраиваемые поля → все по 0–1 мм.

**Excel.** Разметка страницы → Размер → «Niimbot 50x30», Поля → Узкие или настраиваемые; в окне печати выберите принтер «Niimbot …».

**Billz.** В окне печати ценников и штрихкодов выберите принтер «Niimbot …» и размер бумаги вашей этикетки. Если открывается окно печати браузера: «Дополнительные настройки» → Размер бумаги «Niimbot 50x30», Поля «Нет», Масштаб «100%».

Размер бумаги **должен совпадать с этикеткой**. Ширина — поперёк принтера, высота — длина этикетки.

## Настройки (`config.json`)

| Поле | Что это |
|---|---|
| `spoolDir` | Папка, куда Windows складывает задания. По умолчанию `C:\ProgramData\NiimbotBridge\spool` |
| `ghostscriptPath` | `auto` или полный путь к `gswin64c.exe` |
| `keepProcessedJobs` | Сколько напечатанных заданий хранить в `spool\done` |
| `printers[].id` | Короткое имя латиницей, например `b21pro-ble`. Из него получается имя файла задания |
| `printers[].windowsName` | Как принтер будет называться в Windows |
| `printers[].model` | `B1`, `B1_PRO`, `B21_PRO`, `B2_PRO`, `B3S_P`, `B31`, `K3`, `K3_W`, `M2_H` |
| `printers[].transport` | `ble` (Bluetooth) или `serial` (USB) |
| `printers[].address` | Bluetooth: имя или MAC-адрес из `scan -t ble`. USB: COM-порт из `scan -t serial` |
| `printers[].printTask` | `auto` или одно из: `B1`, `B21_V1`, `D110`, `D110M_V4`, `D11_V1`, `B21_L2B`, `H1S` |
| `printers[].density` | Плотность печати 1–5 (не указано = по умолчанию принтера) |
| `printers[].labelType` | `WithGaps` (этикетки с промежутками), `Black` (чёрная метка), `Continuous` (лента), `Transparent` |
| `printers[].rotate` | `auto`, `0`, `90`, `180`, `270` |
| `printers[].threshold` | Порог чёрного 1–254, по умолчанию 128. Меньше = светлее |

## Команды

```powershell
npm run cli -- models                                   # модели и их статус
npm run cli -- scan -t ble                              # найти принтеры
npm run cli -- info -p b21pro-ble                       # подключиться и показать данные принтера
npm run cli -- print файл.pdf -p b21pro-ble             # напечатать PDF, PS или картинку
npm run cli -- print файл.pdf -p b21pro-ble --dry-run --preview preview   # только посмотреть результат
npm run cli -- test-label -p b21pro-ble --width-mm 40 --height-mm 30
npm start                                               # мост для виртуальных принтеров
```

Для подробного журнала добавьте `-d`: `npm run cli -- -d info -p b21pro-ble`.

## Если не печатает

- **Принтер не находится по Bluetooth.** Отключите его от телефона и закройте приложение NIIMBOT на компьютере. Принтер держит только одно подключение.
- **USB: порт занят.** Официальное приложение или драйвер NIIMBOT могут занимать COM-порт. Закройте их.
- **Печать начинается, но этикетка пустая или обрывается.** Укажите `printTask` вручную (попробуйте `B1`, `D110M_V4`, `B21_V1`) и проверьте командой `test-label`.
- **M2 не печатает.** Ему нужна оригинальная этикетка NIIMBOT с RFID-меткой.
- **Задание «пропало».** Проверьте папки `spool\failed` (рядом лежит файл `.error.txt` с причиной) и `spool\done`.
- **Слишком бледно или жирно.** Измените `density` (1–5) или `threshold`.

## Структура проекта

```
src/
  cli.ts         команды
  config.ts      чтение и проверка config.json
  models.ts      таблица моделей
  render.ts      Ghostscript: задание → картинки
  prepare.ts     поворот, ширина головки, чёрно-белое
  printer.ts     подключение и печать (niimblue-node / niimbluelib)
  pipeline.ts    документ → принтер целиком
  watcher.ts     папка заданий виртуальных принтеров
  testlabel.ts   тестовая этикетка
windows/
  install.ps1, uninstall.ps1, add-label-sizes.ps1
test/            автотесты (npm test)
docs/            официальный драйвер, план развития
```

## Благодарности и лицензии

- Протокол NIIMBOT: [niimbluelib](https://github.com/MultiMote/niimbluelib) и [niimblue-node](https://github.com/MultiMote/niimblue-node) от MultiMote (MIT).
- Обработка изображений: [sharp](https://sharp.pixelplumbing.com/) (Apache-2.0).
- [Ghostscript](https://ghostscript.com/) (AGPL) не входит в проект и устанавливается отдельно.

Код проекта распространяется по лицензии MIT, см. [LICENSE](LICENSE). Это не официальная программа NIIMBOT.
