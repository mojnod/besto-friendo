/**
 * Besto Type: the taste model behind a member's archetypes. Twelve archetypes in four families, each one standing for
 * a reason people love anime and manga. Every archetype has one taste axis; a title's AniList genres and tags say how
 * much of each axis it carries, and a member's list says how drawn they are to each.
 *
 * Pure data, no imports: the engine, the app and the tests share it.
 */

export const AXES = ["strategy", "lore", "philosophy", "emotion", "romance", "comfort", "action", "fantasy", "comedy", "artistry", "thrills", "experimental"] as const;
export type Axis = (typeof AXES)[number];
export type AxisVector = Record<Axis, number>;

export const AXIS_LABELS: Record<Axis, string> = {
  strategy: "Strategy", lore: "Lore", philosophy: "Philosophy", emotion: "Emotion", romance: "Romance", comfort: "Comfort",
  action: "Action", fantasy: "Fantasy", comedy: "Comedy", artistry: "Artistry", thrills: "Thrills", experimental: "Experimental",
};

export type FamilyId = "thinkers" | "feelers" | "adventurers" | "enthusiasts";
export type ArchetypeId = "mastermind" | "lorekeeper" | "philosopher" | "empath" | "romantic" | "comfort-seeker" | "hypebeast" | "dreamer" | "chaos-enjoyer" | "connoisseur" | "thrill-seeker" | "eccentric";

export type Family = { id: FamilyId; name: string; tagline: string; color: string };
export type Archetype = { id: ArchetypeId; name: string; short: string; family: FamilyId; axis: Axis; loves: string; blurb: string };

export const FAMILIES: Family[] = [
  { id: "thinkers", name: "The Thinkers", tagline: "Intellectual stimulation, storytelling and discovery", color: "#6E9BF5" },
  { id: "feelers", name: "The Feelers", tagline: "Emotional connection and human experiences", color: "#E86FA3" },
  { id: "adventurers", name: "The Adventurers", tagline: "Excitement, escapism and entertainment", color: "#F08E3E" },
  { id: "enthusiasts", name: "The Enthusiasts", tagline: "Artistic appreciation and distinctive experiences", color: "#5FC97A" },
];

export const ARCHETYPES: Archetype[] = [
  { id: "mastermind", name: "The Mastermind", short: "Mastermind", family: "thinkers", axis: "strategy", loves: "Strategy, mysteries, psychological battles and clever writing.", blurb: "You love outsmarting the plot, catching the hidden move and watching minds collide." },
  { id: "lorekeeper", name: "The Lorekeeper", short: "Lorekeeper", family: "thinkers", axis: "lore", loves: "Worldbuilding, mythology, fictional history and complex universes.", blurb: "You live for a world with depth: maps, histories, systems and secrets to piece together." },
  { id: "philosopher", name: "The Philosopher", short: "Philosopher", family: "thinkers", axis: "philosophy", loves: "Morality, symbolism, existential questions and thought-provoking themes.", blurb: "The stories that stay with you are the ones that leave a question behind." },
  { id: "empath", name: "The Empath", short: "Empath", family: "feelers", axis: "emotion", loves: "Character development, personal struggles and emotional journeys.", blurb: "You follow characters, not plots, and you are not ashamed of the tears." },
  { id: "romantic", name: "The Romantic", short: "Romantic", family: "feelers", axis: "romance", loves: "Relationships, chemistry, romance and meaningful bonds.", blurb: "Slow burns, confessions and the bonds that change people are what you watch for." },
  { id: "comfort-seeker", name: "The Comfort Seeker", short: "Comfort Seeker", family: "feelers", axis: "comfort", loves: "Slice of life, healing stories, wholesome moments and relaxation.", blurb: "Your favourites feel like a warm drink: gentle, kind and easy to come back to." },
  { id: "hypebeast", name: "The Hypebeast", short: "Hypebeast", family: "adventurers", axis: "action", loves: "Epic fights, power systems, competition and legendary moments.", blurb: "You are here for the episode everyone is talking about, and the fight that earned it." },
  { id: "dreamer", name: "The Dreamer", short: "Dreamer", family: "adventurers", axis: "fantasy", loves: "Fantasy, adventure, exploration and extraordinary worlds.", blurb: "You want to be taken somewhere else entirely, and the further away the better." },
  { id: "chaos-enjoyer", name: "The Chaos Enjoyer", short: "Chaos Enjoyer", family: "adventurers", axis: "comedy", loves: "Comedy, absurdity, parody and unpredictable entertainment.", blurb: "If it makes no sense and makes you laugh out loud, it is already a favourite." },
  { id: "connoisseur", name: "The Connoisseur", short: "Connoisseur", family: "enthusiasts", axis: "artistry", loves: "Art direction, animation, illustration, music and craftsmanship.", blurb: "You notice the frame, the score and the linework, and you remember who made them." },
  { id: "thrill-seeker", name: "The Thrill Seeker", short: "Thrill Seeker", family: "enthusiasts", axis: "thrills", loves: "Horror, suspense, survival and disturbing stories.", blurb: "Tension is your comfort food. The darker and more dangerous, the more you lean in." },
  { id: "eccentric", name: "The Eccentric", short: "Eccentric", family: "enthusiasts", axis: "experimental", loves: "Surrealism, experimental storytelling and unconventional ideas.", blurb: "You seek out the strange ones: the titles nobody can quite explain to a friend." },
];

export const ARCHETYPE_BY_AXIS = Object.fromEntries(ARCHETYPES.map((archetype) => [archetype.axis, archetype])) as Record<Axis, Archetype>;
export const ARCHETYPE_BY_ID = Object.fromEntries(ARCHETYPES.map((archetype) => [archetype.id, archetype])) as Record<ArchetypeId, Archetype>;
export const FAMILY_BY_ID = Object.fromEntries(FAMILIES.map((family) => [family.id, family])) as Record<FamilyId, Family>;

type Weights = Partial<AxisVector>;

/** How much of each axis a genre carries (0-1). */
export const GENRE_WEIGHTS: Record<string, Weights> = {
  Action: { action: 1 },
  Adventure: { fantasy: 0.7, action: 0.3, lore: 0.2 },
  Comedy: { comedy: 1 },
  Drama: { emotion: 0.9, philosophy: 0.2 },
  Ecchi: { romance: 0.3, comedy: 0.3 },
  Fantasy: { fantasy: 1, lore: 0.4 },
  Horror: { thrills: 1 },
  "Mahou Shoujo": { fantasy: 0.6, emotion: 0.3 },
  Mecha: { action: 0.6, lore: 0.4, strategy: 0.2 },
  Music: { artistry: 0.9, emotion: 0.2 },
  Mystery: { strategy: 0.9, thrills: 0.3 },
  Psychological: { strategy: 0.5, philosophy: 0.5, thrills: 0.3, experimental: 0.2 },
  Romance: { romance: 1 },
  "Sci-Fi": { lore: 0.7, philosophy: 0.3 },
  "Slice of Life": { comfort: 1 },
  Sports: { action: 0.7, emotion: 0.3 },
  Supernatural: { fantasy: 0.5, thrills: 0.2, lore: 0.2 },
  Thriller: { thrills: 0.8, strategy: 0.4 },
};

/** Tags that say more than genres do. Scaled by the tag's AniList rank (0-100) for the title. */
export const TAG_WEIGHTS: Record<string, Weights> = {
  // Strategy
  Detective: { strategy: 1 }, Crime: { strategy: 0.5, thrills: 0.3 }, Politics: { strategy: 0.8, lore: 0.3, philosophy: 0.2 },
  Military: { strategy: 0.6, action: 0.4 }, Espionage: { strategy: 0.9, thrills: 0.3 }, Gambling: { strategy: 0.8, thrills: 0.3 },
  "Death Game": { strategy: 0.6, thrills: 0.8 }, "Battle Royale": { thrills: 0.6, action: 0.5, strategy: 0.4 }, Conspiracy: { strategy: 0.8, thrills: 0.4 },
  "Board Game": { strategy: 0.8 }, Shogi: { strategy: 1 }, Go: { strategy: 1 }, Mahjong: { strategy: 0.8 }, Poker: { strategy: 0.8 },
  "Card Battle": { strategy: 0.5, action: 0.4 }, "Kingdom Management": { strategy: 0.7, lore: 0.5 }, Economics: { strategy: 0.8, philosophy: 0.2 },
  "Anti-Hero": { strategy: 0.4, philosophy: 0.3 }, Revenge: { strategy: 0.4, thrills: 0.3, emotion: 0.2 }, Noir: { strategy: 0.5, thrills: 0.4, artistry: 0.2 },
  Blackmail: { strategy: 0.5, thrills: 0.3 }, "Proxy Battle": { strategy: 0.5, action: 0.6 }, "Time Loop": { strategy: 0.5, experimental: 0.3, philosophy: 0.3 },
  // Lore
  Mythology: { lore: 1, fantasy: 0.4 }, "Lost Civilization": { lore: 1 }, "Space Opera": { lore: 0.9, action: 0.3 }, Space: { lore: 0.6 },
  Dystopian: { lore: 0.6, philosophy: 0.5, thrills: 0.2 }, "Post-Apocalyptic": { lore: 0.6, thrills: 0.4 }, Historical: { lore: 0.7 },
  "Ancient China": { lore: 0.7 }, Medieval: { lore: 0.5, fantasy: 0.3 }, Steampunk: { lore: 0.7, artistry: 0.2 }, Cyberpunk: { lore: 0.7, philosophy: 0.3 },
  "Alternate Universe": { lore: 0.6, fantasy: 0.3 }, "Ensemble Cast": { lore: 0.4, emotion: 0.2 }, Prophecy: { lore: 0.6, fantasy: 0.4 },
  "Royal Affairs": { lore: 0.4, strategy: 0.3, romance: 0.2 }, War: { lore: 0.5, action: 0.4, emotion: 0.3, philosophy: 0.3 }, "Real Robot": { lore: 0.5, action: 0.4 },
  Alchemy: { lore: 0.6, fantasy: 0.5 }, Cultivation: { lore: 0.5, action: 0.5, fantasy: 0.4 }, "Indigenous Cultures": { lore: 0.6 },
  // Philosophy
  Philosophy: { philosophy: 1 }, Religion: { philosophy: 0.7, lore: 0.3 }, Tragedy: { emotion: 0.8, philosophy: 0.5 }, Afterlife: { philosophy: 0.7, fantasy: 0.4 },
  "Artificial Intelligence": { philosophy: 0.7, lore: 0.3 }, "Memory Manipulation": { philosophy: 0.5, experimental: 0.4, strategy: 0.3 },
  "Human Experimentation": { philosophy: 0.5, thrills: 0.6 }, Environmental: { philosophy: 0.6 }, "Class Struggle": { philosophy: 0.7, emotion: 0.3 },
  Suicide: { philosophy: 0.6, emotion: 0.6 }, Slavery: { philosophy: 0.6, emotion: 0.4 }, Terrorism: { philosophy: 0.4, thrills: 0.5 },
  Seinen: { philosophy: 0.25, strategy: 0.15 }, "Time Manipulation": { philosophy: 0.3, strategy: 0.3, lore: 0.3 }, Pandemic: { philosophy: 0.4, thrills: 0.5 },
  Clone: { philosophy: 0.5, lore: 0.2 }, Cyborg: { philosophy: 0.4, lore: 0.3 },
  // Emotion
  "Coming of Age": { emotion: 0.9, comfort: 0.2 }, "Found Family": { emotion: 0.8, comfort: 0.4 }, "Family Life": { comfort: 0.6, emotion: 0.5 },
  Disability: { emotion: 0.8 }, Bullying: { emotion: 0.8 }, Rehabilitation: { emotion: 0.8 }, "Estranged Family": { emotion: 0.8 }, Orphan: { emotion: 0.6 },
  Parenthood: { emotion: 0.6, comfort: 0.5 }, Adoption: { emotion: 0.7, comfort: 0.3 }, Amnesia: { emotion: 0.4, strategy: 0.3 }, Medicine: { emotion: 0.5 },
  "Body Image": { emotion: 0.7 }, Poverty: { emotion: 0.6 }, Hikikomori: { emotion: 0.6, comedy: 0.2 }, "Elderly Protagonist": { emotion: 0.5, comfort: 0.3 },
  Josei: { emotion: 0.4, romance: 0.3 }, Biographical: { emotion: 0.5, artistry: 0.2 }, Autobiographical: { emotion: 0.6, artistry: 0.3 },
  // Romance
  "Love Triangle": { romance: 1, emotion: 0.3 }, "Unrequited Love": { romance: 0.9, emotion: 0.5 }, Cohabitation: { romance: 0.7, comedy: 0.3 },
  "Fake Relationship": { romance: 0.9, comedy: 0.4 }, Marriage: { romance: 0.8, comfort: 0.3 }, "Arranged Marriage": { romance: 0.9 }, Matchmaking: { romance: 0.8 },
  "Boys' Love": { romance: 1 }, Yuri: { romance: 1 }, "Teens' Love": { romance: 1 }, "Female Harem": { romance: 0.7, comedy: 0.4 }, "Male Harem": { romance: 0.8 },
  "Mixed Gender Harem": { romance: 0.7, comedy: 0.3 }, "Age Gap": { romance: 0.6 }, Interspecies: { romance: 0.6, fantasy: 0.4 }, Shoujo: { romance: 0.4, emotion: 0.3 },
  Villainess: { romance: 0.5, fantasy: 0.4, strategy: 0.3 }, Tsundere: { romance: 0.4, comedy: 0.3 }, Heterosexual: { romance: 0.5 }, Polyamorous: { romance: 0.8 },
  // Comfort
  Iyashikei: { comfort: 1 }, "Cute Girls Doing Cute Things": { comfort: 0.9, comedy: 0.3 }, "Cute Boys Doing Cute Things": { comfort: 0.9, comedy: 0.3 },
  Food: { comfort: 0.8 }, Agriculture: { comfort: 0.8 }, Horticulture: { comfort: 0.8 }, Camping: { comfort: 0.9 }, "Outdoor Activities": { comfort: 0.7 },
  Rural: { comfort: 0.6 }, Animals: { comfort: 0.6 }, "Primarily Animal Cast": { comfort: 0.5, comedy: 0.3 }, Travel: { comfort: 0.6, fantasy: 0.4 },
  "School Club": { comfort: 0.6, comedy: 0.3 }, Crafts: { comfort: 0.6, artistry: 0.4 }, Fishing: { comfort: 0.6 }, Inn: { comfort: 0.6 }, Restaurant: { comfort: 0.6 },
  Work: { comfort: 0.4 }, Office: { comfort: 0.3, comedy: 0.3 }, Kids: { comfort: 0.5 }, "Primarily Child Cast": { comfort: 0.4 }, Chibi: { comfort: 0.4, comedy: 0.4 },
  Konbini: { comfort: 0.5 }, Coastal: { comfort: 0.4 }, Snowscape: { comfort: 0.3, artistry: 0.2 },
  // Action
  "Martial Arts": { action: 1 }, "Super Power": { action: 0.9, fantasy: 0.3 }, Superhero: { action: 0.9 }, Swordplay: { action: 0.8 }, Guns: { action: 0.7 },
  "Super Robot": { action: 0.8 }, Shounen: { action: 0.5 }, "E-Sports": { action: 0.6, strategy: 0.3 }, "Video Games": { action: 0.3, fantasy: 0.3 }, Tokusatsu: { action: 0.8 },
  Henshin: { action: 0.6, fantasy: 0.4 }, Kaiju: { action: 0.7, thrills: 0.3 }, Boxing: { action: 0.9, emotion: 0.3 }, Wuxia: { action: 0.8, lore: 0.4 },
  Spearplay: { action: 0.7 }, Archery: { action: 0.5 }, Assassins: { action: 0.6, thrills: 0.4 }, Yakuza: { action: 0.5, strategy: 0.3 }, Mafia: { action: 0.4, strategy: 0.5 },
  Ninja: { action: 0.7 }, Samurai: { action: 0.7, lore: 0.3 }, Delinquents: { action: 0.6 }, Basketball: { action: 0.7 }, Volleyball: { action: 0.7 },
  Football: { action: 0.7 }, Baseball: { action: 0.6 }, Tennis: { action: 0.6 }, Cycling: { action: 0.5 }, Swimming: { action: 0.5 }, Wrestling: { action: 0.7 },
  Gangs: { action: 0.5 }, Pirates: { action: 0.5, fantasy: 0.5 }, Vikings: { action: 0.6, lore: 0.4 },
  // Fantasy
  Isekai: { fantasy: 1 }, "Reverse Isekai": { fantasy: 0.5, comedy: 0.4 }, Magic: { fantasy: 0.9 }, Dragons: { fantasy: 0.8 }, Elf: { fantasy: 0.7 },
  Dungeon: { fantasy: 0.8, action: 0.3 }, "Urban Fantasy": { fantasy: 0.7 }, Demons: { fantasy: 0.6, action: 0.2 }, Gods: { fantasy: 0.7, lore: 0.3 },
  Youkai: { fantasy: 0.7, comfort: 0.2 }, "Fairy Tale": { fantasy: 0.8, comfort: 0.3 }, Witch: { fantasy: 0.7 }, "Virtual World": { fantasy: 0.7, action: 0.3 },
  Reincarnation: { fantasy: 0.6 }, "Creature Taming": { fantasy: 0.6, comfort: 0.3 }, Exorcism: { fantasy: 0.6, action: 0.4 }, Curses: { fantasy: 0.5, thrills: 0.4 },
  Necromancy: { fantasy: 0.6, thrills: 0.3 }, Shapeshifting: { fantasy: 0.5 }, Wilderness: { fantasy: 0.5 }, Desert: { fantasy: 0.3 }, Angels: { fantasy: 0.6 },
  Fairy: { fantasy: 0.6 }, Mermaid: { fantasy: 0.6 }, Vampire: { fantasy: 0.5, thrills: 0.3 }, Werewolf: { fantasy: 0.5, thrills: 0.3 },
  // Comedy
  Parody: { comedy: 1 }, Satire: { comedy: 0.8, philosophy: 0.3 }, Slapstick: { comedy: 1 }, "Surreal Comedy": { comedy: 0.7, experimental: 0.6 },
  Manzai: { comedy: 0.9 }, Chuunibyou: { comedy: 0.7 }, Gyaru: { comedy: 0.4, romance: 0.3 }, "Otaku Culture": { comedy: 0.6 }, Crossdressing: { comedy: 0.4 },
  "Gender Bending": { comedy: 0.4 }, "Body Swapping": { comedy: 0.5, fantasy: 0.3 }, "4-koma": { comedy: 0.6, comfort: 0.4 }, Rakugo: { comedy: 0.6, artistry: 0.5 },
  "Primarily Female Cast": { comfort: 0.2, comedy: 0.2 },
  // Artistry
  "Classical Music": { artistry: 1, emotion: 0.3 }, Band: { artistry: 0.8, comfort: 0.3 }, "Rock Music": { artistry: 0.7 }, "Jazz Music": { artistry: 0.9 },
  "Hip-hop Music": { artistry: 0.7 }, "Metal Music": { artistry: 0.7 }, "Musical Theater": { artistry: 0.9 }, Dancing: { artistry: 0.7 }, Ballet: { artistry: 0.9 },
  Idol: { artistry: 0.6, comfort: 0.2 }, Drawing: { artistry: 1 }, Photography: { artistry: 0.9 }, Calligraphy: { artistry: 0.9 }, Filmmaking: { artistry: 1 },
  Writing: { artistry: 0.8 }, Acting: { artistry: 0.8 }, Fashion: { artistry: 0.7 }, Makeup: { artistry: 0.5 }, Kabuki: { artistry: 0.8 },
  "Classic Literature": { artistry: 0.8, philosophy: 0.3 }, Modeling: { artistry: 0.5 }, Gekiga: { artistry: 0.6, philosophy: 0.3 }, "Full Color": { artistry: 0.3 },
  "Vocal Synth": { artistry: 0.6 },
  // Thrills
  Survival: { thrills: 0.9, action: 0.2 }, Gore: { thrills: 0.9 }, "Body Horror": { thrills: 1 }, "Cosmic Horror": { thrills: 1, experimental: 0.3 },
  Zombie: { thrills: 0.9, action: 0.3 }, Torture: { thrills: 0.9 }, Cannibalism: { thrills: 0.9 }, "Eco-Horror": { thrills: 0.9 }, Ghost: { thrills: 0.6, fantasy: 0.3 },
  Cult: { thrills: 0.7, strategy: 0.3 }, Fugitive: { thrills: 0.7, action: 0.3 }, Prison: { thrills: 0.6, strategy: 0.3 }, Yandere: { thrills: 0.6, romance: 0.3 },
  "Criminal Organization": { thrills: 0.5, strategy: 0.4 }, "Natural Disaster": { thrills: 0.7, emotion: 0.3 }, Drugs: { thrills: 0.5, philosophy: 0.3 },
  Brainwashing: { thrills: 0.6, strategy: 0.3 }, Monster: { thrills: 0.5 }, Rescue: { thrills: 0.4, emotion: 0.3 },
  // Experimental
  Denpa: { experimental: 1 }, Meta: { experimental: 0.9, comedy: 0.3 }, "Achronological Order": { experimental: 0.8, strategy: 0.2 }, Anthology: { experimental: 0.6 },
  Rotoscoping: { experimental: 0.8, artistry: 0.6 }, "Stop Motion": { experimental: 0.6, artistry: 0.8 }, Puppetry: { experimental: 0.6, artistry: 0.6 },
  "No Dialogue": { experimental: 0.8, artistry: 0.6 }, "Mixed Media": { experimental: 0.8, artistry: 0.5 }, Achromatic: { experimental: 0.5, artistry: 0.5 },
  "Ero Guro": { experimental: 0.6, thrills: 0.7 }, Psychosexual: { experimental: 0.5, thrills: 0.4, philosophy: 0.3 }, "Dissociative Identities": { experimental: 0.5, thrills: 0.4 },
  "Non-fiction": { experimental: 0.3, artistry: 0.3 }, POV: { experimental: 0.6 }, "Graduation Project": { experimental: 0.6, artistry: 0.5 }, Flash: { experimental: 0.4 },
  "Full CGI": { experimental: 0.3 }, Episodic: { comfort: 0.2, experimental: 0.15 }, "Time Skip": { emotion: 0.2, lore: 0.2 },
};

/** Fan-behaviour traits, separate from taste: how someone watches and rates, not what. */
export type TraitId = "hidden-gem-hunter" | "seasonal-addict" | "manga-purist" | "certified-critic" | "completionist" | "old-school" | "genre-hopper" | "loyalist" | "easy-enjoyer" | "rewatcher";
export type Trait = { id: TraitId; name: string; meaning: string };

export const TRAITS: Trait[] = [
  { id: "hidden-gem-hunter", name: "Hidden Gem Hunter", meaning: "Enjoys lesser-known titles" },
  { id: "seasonal-addict", name: "Seasonal Addict", meaning: "Follows currently airing anime" },
  { id: "manga-purist", name: "Manga Purist", meaning: "Strong preference for manga" },
  { id: "certified-critic", name: "Certified Critic", meaning: "Particularly selective with high ratings" },
  { id: "completionist", name: "Completionist", meaning: "Rarely drops a series" },
  { id: "old-school", name: "Old School", meaning: "Enjoys older anime and manga" },
  { id: "genre-hopper", name: "Genre Hopper", meaning: "Enjoys a diverse range of genres" },
  { id: "loyalist", name: "Loyalist", meaning: "Strong preference for particular franchises" },
  { id: "easy-enjoyer", name: "Easy Enjoyer", meaning: "Generally generous with ratings" },
  { id: "rewatcher", name: "Rewatcher", meaning: "Frequently revisits favourite series" },
];
export const TRAIT_BY_ID = Object.fromEntries(TRAITS.map((trait) => [trait.id, trait])) as Record<TraitId, Trait>;
