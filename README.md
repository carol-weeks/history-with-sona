# History With Sona

Every kind of history, for blind and sighted learners. 128 courses in 13 levels, from first grade through college, read aloud by Cristy and Marshall, the voices from Words with Cristy & Marshall.

Every course has:

- a textbook, with one chapter for each lesson
- lessons, with words and dates to know
- a quiz at the end of each lesson
- a study guide, with your own notes and a practice quiz
- your progress saved under your name, with a Sign In and Save Progress button on every page
- a final exam of 10 to 25 questions, depending on the level, with a review of what you missed

## Levels

You choose your level when you begin, and you can change it at any time without losing your scores. The youngest grades have short chapters, simple words and three answers to choose from. The college courses are about historians, evidence and debates. The levels are our own and do not follow the plan of any one school or state.

Every level has Native American, American, Medieval, Renaissance, Scottish and Irish history. The levels also have:

- For every level, in plain words: The History of Braille; The History of Helen Keller; The History of Ray Charles; The History of Chief Joseph and the Nez Perce; The History of the Bible
- First grade: Me, My Family and Long Ago; Special Days and Special People
- Second grade: How People Lived Together; People Who Changed the World
- Third grade: Wonders of Long Ago; Explorers and First Nations
- Fourth grade: The Thirteen Colonies; Moving West
- Fifth grade: Birth of a New Nation, with Everyday Life and Family History
- Ninth to twelfth grade add: Empires Compared; Ideology and Total War; American History Through Its Documents; Rights on Trial
- College: Historiography and Method; The Atlantic World and Slavery; The Great Divergence; Nations, Empire and Decolonization

The other courses, for fifth to twelfth grade: How Historians Work, Prehistory, Ancient Civilizations, Ancient Greece and Rome, The Middle Ages, Renaissance to Exploration, Revolutions and Industry, The World Wars, The World Since 1945, American, Native American, African American, African, Asian, European, Latin American and Caribbean, Middle Eastern, Canada with Australia and the Pacific, Women's, Disability and Blind History, Religion, Science and Technology, Medicine, Art and Architecture, Music with Books and Film, Economic and Labor, Military, Law and Government, Everyday Life, the Sea, Travel and the Environment, Ideas and Education, and Family and Local History.

## Install on Linux

With Nix (Sona, NixOS): `nix-build`, then `result/bin/history-with-sona`.

The voices run on your own computer, with no internet. If Piper is missing, eSpeak NG talks instead.

## Keys

F1 help, F2 voices on or off, F3 sounds on or off, F5 repeat, F6 pause or go on, F7 back a paragraph, F8 forward a paragraph, the number of an answer chooses it, Control 1 to 6 open a tab, Control S save, Control Q close, Escape stop the voice or go back.

## About the textbooks

They were written for this app in plain words, with help from Claude, an AI made by Anthropic. They are short introductions. They have not been checked by a history teacher, so check a second source for school work.

The courses are plain text files in `content`. The format is explained at the top of `www/history.js`.

## Tests

`node tests/test_content.js` checks every course. `python3 tests/reading_level.py` measures how hard each textbook is to read. `tests/check.sh BUILT_APP OUTPUT_FOLDER` opens the app on hidden screens with private folders.

## License

Copyright (C) 2026 Carol and Josh (jhdrummer3). GNU Affero General Public License, version 3 or later. See LICENSE.

The voices: Kristin (public domain) and Joe (CC0), from rhasspy/piper-voices.
