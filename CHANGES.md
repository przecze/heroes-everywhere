# Changes

## Release 2

The biggest release since the first: a new computer opponent underneath, full controller play, the phone windows
rebuilt on the original's own parts, and several hundred rule fixes checked against the Heroes III wiki.

### Play with a controller

- Any standard controller (PlayStation, Xbox or Nintendo layout, each with its own button names) turns on with its
  first button press; the mouse or keyboard brings the desktop back until its next press.
- On the map the aim sits in the middle of the view: the left stick slides the map under it, the right stick zooms,
  the d-pad goes into the panel's heroes, towns, buttons and army, and the status line says what ✕ does at the aim.
  Resting the aim on monsters, a hero or a town shows its info by itself.
- In every window the d-pad moves a gold frame over the buttons, slots and lists; ✕ presses, ○ cancels, and a window
  opens with OK framed. Army slots grab, swap and split; sliders and the split window step, jump and halve; L1 / R1
  page through a town's windows and through your heroes.
- In battle the stick steps hex by hex, the attack comes from the side the aim came from, and a row under the aimed
  hex says what ✕ does there. Wait and Defend are held a moment so a slip doesn't waste a turn.
- The button symbols are small coins set into the game's own buttons; a TV view makes room for bigger ones. The main
  menu, New Game and the scenario list are walked with the d-pad too.
- ☰ → Show controller draws a see-through controller on screen that lights up with the presses, for recordings.

### The computer opponent

- **One AI for every seat**, rebuilt from the ground up: it plays to win (each move judged by the chance of winning it
  buys), not to get rich.
- **It sizes up a fight by eye, as you do.** It no longer plays a battle out in its head before taking it: it reads
  the two armies, heroes, spells and walls and estimates its chance from tens of thousands of recorded battles. Turns
  are much shorter (a late turn of three computers: about 20 seconds before, 7 now), and it can misjudge a close fight.
- **It gathers its armies and stays on one rival in a long game.** Each kingdom reckons how strong it would be with all
  its troops under its best hero, goes to war on one rival when it is ahead and holds when it is not, brings the
  troops from its towns and its lesser heroes to the main army, keeps town garrisons only against raiders, upgrades
  the stacks that gain most first, and builds its seventh-level dwelling in the second month where it used to come in
  the third. Its turns are about 1.6 times faster again, and across the bundled maps it takes rival towns on a
  hundred maps in four weeks where it took them on eighty.
- **It picks its fights with map guards with care.** A guard it knows only as "a pack" or "a horde" is reckoned
  across everything that word can mean, a guard that next week's army beats cleanly is left for next week, creature
  banks are weighed the same way, and in its first week the main hero takes all its troops along. Measured against
  its play of a day earlier in the same games (16 maps, six weeks): a sixth as many fights lost to guards, main
  heroes two levels higher, the best army a quarter bigger.
- **It goes out and conquers.** It looks for rivals it hasn't seen, breaks through guards and garrisons that stand
  between, keeps a garrison in taken towns, raises a second army when the first is full, gathers its troops before the
  last push and finishes a beaten rival. A kingdom without a town goes and takes one. A town it has seen across
  unexplored ground is a goal at once, and it fights the guards on the way there when it can beat them.
- **It sees who holds a town.** It counts the hero standing in a town's gate and the hero up in its garrison (a town
  with both is two battles, and it reckons both) and the arrow towers, it no longer attacks on a small chance "for the
  damage", and after a battle it plans again with the army it has left. A hero up in a garrison is known to it only
  once it has seen the town, as for a player.
- **A computer that is ahead of you comes for your main army,** not only for your towns, when it can beat it: that
  army would take the towns back behind it. On a map with many players it compares itself with the one rival whose
  army it is, so the computers fight each other's heroes, and yours, from the third week on.
- **It fights a siege better.** Its walkers no longer wade through the moat again and again, its flyers no longer land
  in it, it doesn't wait under the arrow towers for a garrison that isn't coming out, and a battle in which nobody
  strikes no longer drags on. Of the sieges of citadels and castles that could go either way it wins 69 in 100, where
  it won 64.
- **It crosses the sea and the map's gates by every means:** boats on shore or bought at any shipyard, whirlpools,
  monoliths, several legs in a row; it fetches keys at Keymaster's Tents and walks through opened border gates.
  Maps where some town was out of its reach went from 95 of the 228 bundled maps to 6.
- **It builds and grows like a player:** it builds in more than one town a day (each town on about half of its
  days), the market selling what it lacks; it upgrades its troops, flags creature dwellings and buys there, clears
  creature banks it can beat, digs up the Grail, uses its towns' special buildings, wears its best artifacts and levels
  its heroes sensibly. It picks up what lies along its way, also with a stronger rival somewhere near: what it can
  fetch and still end the day out of that rival's reach.
- **It defends with sense:** a threatened town calls its main hero home, and the hero gets there, a stop at a time
  through its own garrisons, monoliths and boats. Garrisons are sized against the raiders it has seen; a hero that
  went up into a garrison comes down again when the danger has passed, and one that guards a town leaves it only for
  a fight it can reach the same day. It remembers the ground, towns, monsters and garrisons hidden again by a
  Necropolis's Cover of Darkness, as a player does.
- **It fights a battle with a plan,** thinking each move through to the end: shooters keep shooting, Blind goes on
  your shooters, Tactics setups are tried out, breath and wide blows are aimed to catch the most. It no longer knows
  its morale, luck or damage rolls in advance. A beaten hero makes you pay for a round or two, then retreats in time.
  Wandering monsters fight just as hard, against you and against the computer.
- **New Game says how the computer plays each map:** a coloured dot and a few words on the scenario card (plays well,
  slow to attack, weak here and why), graded on 221 of the 228 bundled maps; it can be switched off.
- In campaigns the computer plays for the map's own victory, and guards keep the patrol radius the map gave them.

### Battles

- Many rules checked against the wiki: luck, war machines (they take Cure, Bless and the like; Bless and Curse change
  a Ballista's damage), elementals' opposite schools, Land Mines stop the walker, Fire Wall burns mid-walk, Clone acts
  at once, Wights heal on their turn, a meditating Couatl takes no blow back, the Golden Bow's full arrow over walls,
  Faerie Dragons under the Orb of Inhibition, Sandworms at sea, Earthquake and the moat by the book, and more.
- Aiming shows more: area spells shade every hex they cover, damage spells say the damage and kills, a splash or
  breath marks every stack it will hit, raising spells say how many rise, and a stack's reach is one soft tinted region.
- A health line under every stack's count; the turn queue lists only the stacks that will act.
- Magogs and Liches can aim their blast at any hex from the alternate action's button.
- Armor of the Damned and the Angelic Alliance cast their opening spells where you can see them.
- In a siege the defending hero stands on the field, as in the original; a town with a visiting hero falls in one
  siege; the computer's Tactics is shown as its stacks walking to their places.
- Everything after a battle (results, artifacts, Eagle Eye, Necromancy, level-ups, the town taken) comes in one queue.
- Morale and luck boxes explain every modifier; hovering a hero shows its numbers; a click on a stack you can only
  look at opens its window.
- Fixed: a hand-fought battle no longer goes to Quick Combat after a reload; Restart after a quick combat no longer
  trips over a level-up; captured Spell Scrolls keep their spell.

### The adventure map and its rules

- Map objects roll what they hold as in the original: Trees of Knowledge that ask for gold or gems, Scholars that teach
  spells, one Pyramid spell per game, Ancient Lamps, Black Markets, Universities, Magic Springs and more.
- Creatures given to a full army wait in the original's garrison window for you to make room (they used to be lost).
- The magic grounds work on the map too (expert map spells on Rocklands, Magic Plains and the rest; none above level 1
  on Cursed Ground); Favorable Winds speed boats.
- A defended town is fought from before its gate, attacking a hero costs the step, a guard beaten on the way takes the
  place too, a monster guards a mine only from its door, and teleports with someone at the exit start the battle there.
- Spells as the original shows them: Dimension Door dims what it can't reach, Town Portal lists every town (and names
  the one it will take you to below Advanced), View Air and View Earth show on the minimap, the puzzle map is grey land
  with the X near the Grail.
- Everything you own keeps its surroundings in sight; your dwellings tell how many creatures wait; level-ups and
  Learning come at once; Eagle Eye and Pathfinding as Horn of the Abyss has them; Wisdom and magic schools offered on
  time; monsters join less often and never for gold without Diplomacy.
- Beating every rival always wins, also on maps whose own goal is something else.
- A town's picture opens the town and only its gate sends the hero there; the cursor follows the view as it scrolls;
  a click during a walk stops the hero on the next tile; rival heroes are seen walking in from the dark.
- Random maps' terrain edges now look like the map editor's (98-100% of tiles get the editor's picture).
- Horn of the Abyss's balance for its own war machine and creatures: a Cannon costs 3,000 gold, and a map monster
  left at a random size gets that creature's own range (Angels come 4 to 10, Sprites 20 to 30, Sea Dogs 12 to 20).

### Towns

- Every dwelling needs the Fort, as in Horn of the Abyss; Recruit all works before the Fort stands.
- The hall greys what can never be built here and reds only what waits on gold or buildings; building costs line up
  under their icons; recruit windows offer only creatures the army has room for.
- A hired hero (or one arriving by Castle Gate or Town Portal) gets the town's gifts at once, told inside the town.
- An upgrade fades in over what it upgrades; up and down arrows go through your towns; the date shows in the town
  screen.
- Portal of Summoning counts every dwelling you own.

### Phones

- Every phone window now stands on the original's own parts, sized for a thumb: the recruit window, the fort (a
  draggable list of the desktop's level panels), Build, the Blacksmith, the Mage Guild, the markets, the Quest Log's
  parchment, the University, the Altar of Sacrifice, the Shipyard, the Hill Fort, the Thieves' Guild, the Skeleton
  Transformer, the level-up window and the garrison window.
- Building something on a phone is a moment: the town's picture glides to the new building as it appears.
- Thumb-sized targets in the town; the town widget manages the garrison as the hero widget does its army; bigger
  morale and luck on the hero chip; End Turn shows whose turn it is while the others move.

### Multiplayer

- Allies as in the original: walk into an ally's town (learn its spells, upgrade, leave troops), meet allied heroes
  and give them troops and artifacts, use an ally's shipyard and garrisons.
- Teams in the lobby, also beside computer colours; a started room still shows its settings.
- The host can take the game back to before the last battle or the start of the day, if everyone agrees.
- A game with friends ends like a single-player one (the film, the score, the high scores); the computer standing in
  for a friend who left keeps playing through a reload; the multiplayer list shows only games with friends.

### Saves and campaigns

- A campaign is one row in Load Game, its scenarios on one timeline; campaign progress follows you between devices.
- A point before every battle on your game's timeline; the moment you play stays on its top line.
- Continue goes on where you last played, on any device; a game played on two devices is one row.
- A cloud save on a dead wifi waits and goes up later.
- The original's campaigns keep to their own era (no Horn of the Abyss creatures or heroes); scenarios end on their
  own objective; Union starts with the whole Angelic Alliance; a campaign's starting building is the right one.
- Short games left early sit behind their own button in Load Game.

### Interface

- The whole backpack in one window; a set's assembly question from any of its worn parts; Spell Scrolls name their
  own spell; combination artifacts light only the slots where they fit.
- Horn of the Abyss's quick stack clicks (Shift, Ctrl, Alt and their combinations) in every army window.
- Next Hero greys out once no hero can step; the minimap follows you out of the underground; Town Portal's list has the
  original's slider; touchpad scrolling moves lists a row at a time.
- Switching the language mid-game switches the game's own words too; more of the rules' messages in Polish and German.
- A random map's settings show at once and Begin starts that map.
- The advanced-start test maps are off New Game's list unless switched on.

## Release 1

- Without the HotA installer the main menu and loading screen show the original's pictures, even where HotA's
  were unpacked or kept by the browser before (taking the installer out of installers/ now takes its files too).
- The game's own names in the browser, the environment (HEROES_DATA_DIRS ...) and the scripting handle
  (window.heroes) say "heroes".
- Without HotA's files: the quick exchange buttons (all one way, swap), Min / Max by the sliders and the town's
  Exchange button stay, drawn as plain arrows; New Game starts with HotA's content off.
- A map's story window waits for the loading screen to finish; "X is moving" goes as your turn starts.
- Battles: a wide creature strikes from any of the eight sides around a hex; breath attacks follow the original;
  fliers and the moat, the drawbridge and the Dreadnought's punch as the original.
- Routes go through your own garrisons; a route ends at its object's visit; entrances closed above work both ways.
- Holding any battle or map button says what it does, and a held pop-up stays after the finger lifts.
- Phones: battles no longer freeze while aiming; the map's ground jumps at once; HotA's creatures take far less memory;
  the marketplace pays with a tap on one of seven resource cards.
- New games start on Hard (130%); random dwellings tied to a town take its faction.
- New Game: the desktop and phone screens share one setup, so they no longer disagree.
- Fixed: no "move" reminder for a hero that can't step; a full army at a dwelling makes room; a tap inside a window
  never closes it.

- Towns on the map show what is built in them: the village, the walls, the Capitol.
- Undo in battle: back to before your last move (the battle's menu, or Ctrl+Z).
- A new computer opponent: it plans its economy
  around its rivals, flees stronger armies, takes guarded routes, teleports and boats, and casts adventure spells
  (Fly, Water Walk, Dimension Door, Town Portal, Visions and more).
- The computer's personality is picked with the original's arrows in Advanced Options and on Random Map.
- Phones: smoother play (the map draws only what is near the screen, 60 frames a second at most); the battle log
  in words with every effect; upright battles show only the heroes' front half.
- Monsters are drawn exactly where they stand.
- Phones: the battle menu as nine tiles with Undo first; one shopping list for every shop; upright towns show each
  hero against its own army; windows full width.
- Map objects say what they do, on hover and in the long-press pop-up.
- Sieges: the drawbridge follows the original (corpses hold it down), towers aim as the original.
- Seers, banks, week animals and objects' names in the game's language.
- Fixed: a texture leak that crashed phones after a while; a hired hero's army now matches the tavern's preview;
  a game played on another device no longer hangs here.

- The licence is MIT.
- The computer plays fair: it decides only on what its player can see. Full games end again (Free for All, seed 2:
  Red wins on day 425).
- Every message, the battle log and the market speak the game's own lines from your files, in your installer's
  language; nothing of the game's text is in this repository.
- The original heroes' starting armies follow your installer: Horn of the Abyss sizes with its installer, the
  original's without.
- On a computer the adventure map is drawn at the screen's own pixels, so it stays sharp zoomed out.
- Siege tactics; boats in their faction's look; the Capitol greyed where it can't be built; movement bars per tile;
  portraits in the hero exchange; the sound of an empty find; map objects' titles in the game's language.
