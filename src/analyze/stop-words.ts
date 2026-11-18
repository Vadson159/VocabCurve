export const GERMAN_STOP_WORDS = new Set([
  // Articles
  "der", "die", "das", "den", "dem", "des",
  "ein", "eine", "einen", "einem", "einer", "eines",
  // Pronouns
  "ich", "du", "er", "sie", "es", "wir", "ihr",
  "mich", "dich", "sich", "uns", "euch",
  "mir", "dir", "ihm", "ihnen",
  "mein", "meine", "meinen", "meinem", "meiner", "meines",
  "dein", "deine", "deinen", "deinem", "deiner", "deines",
  "sein", "seine", "seinen", "seinem", "seiner", "seines",
  "ihr", "ihre", "ihren", "ihrem", "ihrer", "ihres",
  "unser", "unsere", "unseren", "unserem", "unserer", "unseres",
  "euer", "eure", "euren", "eurem", "eurer", "eures",
  // Demonstratives / Relatives
  "dieser", "diese", "dieses", "diesen", "diesem",
  "jener", "jene", "jenes", "jenen", "jenem",
  "welcher", "welche", "welches", "welchen", "welchem",
  // Prepositions
  "in", "an", "auf", "aus", "bei", "mit", "nach", "von", "zu",
  "für", "über", "unter", "vor", "hinter", "neben", "zwischen",
  "um", "durch", "gegen", "ohne", "bis", "seit", "während",
  // Conjunctions
  "und", "oder", "aber", "denn", "sondern", "weil", "dass",
  "wenn", "als", "ob", "obwohl", "damit", "bevor", "nachdem",
  "solange", "sowohl", "weder", "noch", "entweder",
  // Auxiliary / Modal verbs
  "ist", "sind", "war", "waren", "bin", "bist", "seid",
  "hat", "haben", "hatte", "hatten", "habe", "hast",
  "wird", "werden", "wurde", "wurden", "wirst", "werdet",
  "kann", "können", "konnte", "konnten", "kannst", "könnt",
  "muss", "müssen", "musste", "mussten", "musst", "müsst",
  "soll", "sollen", "sollte", "sollten", "sollst", "sollt",
  "will", "wollen", "wollte", "wollten", "willst", "wollt",
  "darf", "dürfen", "durfte", "durften", "darfst", "dürft",
  "mag", "mögen", "mochte", "mochten", "magst", "mögt",
  "möchte", "möchten", "möchtest", "möchtet",
  // Common adverbs / particles
  "nicht", "auch", "so", "da", "dort", "hier", "nur", "schon",
  "noch", "mehr", "sehr", "ganz", "ja", "nein", "doch",
  "dann", "nun", "mal", "eben", "halt", "wohl",
  "immer", "nie", "oft", "manchmal", "wieder",
  "jetzt", "heute", "gestern", "morgen",
  // Question words
  "was", "wer", "wen", "wem", "wessen", "wo", "wie", "warum", "wann",
  // Other function words
  "man", "kein", "keine", "keinen", "keinem", "keiner", "keines",
  "alle", "alles", "jeder", "jede", "jedes", "jeden", "jedem",
  "viel", "viele", "vielen", "vielem", "vieler",
  "etwas", "nichts",
  "selbst", "selber",
  "zum", "zur", "vom", "am", "im", "ins", "ans",
  "darüber", "dazu", "davon", "dabei", "dafür", "dagegen",
  "darum", "darauf", "daraus", "daran", "darin",
]);

export const SPANISH_STOP_WORDS = new Set([
  // Articles
  "el", "la", "los", "las", "un", "una", "unos", "unas", "al", "del",
  // Pronouns
  "yo", "tú", "él", "ella", "ello", "nosotros", "nosotras", "vosotros", "vosotras", "ellos", "ellas", "usted", "ustedes",
  "me", "te", "se", "nos", "os", "lo", "la", "le", "los", "las", "les", "mí", "ti", "sí", "conmigo", "contigo",
  "mi", "mis", "tu", "tus", "su", "sus", "nuestro", "nuestra", "nuestros", "nuestras", "vuestro", "vuestra", "vuestros", "vuestras",
  // Prepositions
  "a", "ante", "bajo", "cabe", "con", "contra", "de", "desde", "durante", "en", "entre", "hacia", "hasta", "mediante", "para", "por", "según", "sin", "so", "sobre", "tras",
  // Conjunctions
  "y", "e", "ni", "que", "qué", "o", "u", "pero", "mas", "sino", "porque", "pues", "aunque", "si",
  // Verbs
  "soy", "eres", "es", "somos", "sois", "son", "era", "eras", "éramos", "eran", "ser", "sido",
  "estoy", "estás", "está", "estamos", "estáis", "están", "estaba", "estaban", "estar", "estado",
  "he", "has", "ha", "hemos", "habéis", "han", "había", "habían", "haber", "hay",
  "tengo", "tienes", "tiene", "tenemos", "tenéis", "tienen",
  "fui", "fuiste", "fue", "fuimos", "fuisteis", "fueron",
  // Adverbs / Other
  "no", "sí", "ya", "muy", "más", "cuando", "cuándo", "donde", "dónde", "quien", "quién", "quienes", "como", "cómo", "cual", "cuál", "cuales", "cuanto", "cuanta", "cuantos", "cuantas",
  "este", "esta", "estos", "estas", "ese", "esa", "esos", "esas", "aquel", "aquella", "aquellos", "aquellas", "esto", "eso", "aquello",
  "todo", "toda", "todos", "todas", "algo", "nada", "alguien", "nadie", "alguno", "alguna", "algunos", "algunas", "ninguno", "ninguna",
  "también", "tampoco", "solo", "sólo", "aquí", "allí", "ahí", "así", "entonces", "pero"
]);

export const POLISH_STOP_WORDS = new Set([
  // Pronouns
  "ja", "ty", "on", "ona", "ono", "my", "wy", "oni", "one",
  "mnie", "ciebie", "jego", "jej", "nas", "was", "ich", "go", "ją", "je",
  "mi", "ci", "mu", "nim", "nią", "nami", "wami", "nimi",
  "mój", "moja", "moje", "twój", "twoja", "twoje", "nasz", "nasza", "nasze", "wasz", "wasza", "wasze", "swój", "swoja", "swoje",
  // Prepositions
  "w", "we", "z", "ze", "na", "do", "dla", "o", "od", "ode", "po", "nad", "nade", "pod", "pode", "przed", "za", "przy", "bez", "u", "przez", "między",
  // Conjunctions
  "i", "a", "oraz", "albo", "lub", "czy", "ale", "lecz", "jednak", "żeby", "aby", "bo", "ponieważ", "że", "jeśli", "jeżeli", "gdy", "kiedy",
  // Verbs
  "jestem", "jesteś", "jest", "jesteśmy", "jesteście", "są", "być",
  "byłem", "byłeś", "był", "była", "było", "byliśmy", "byliście", "byli", "były",
  "będę", "będziesz", "będzie", "będziemy", "będziecie", "będą",
  // Other
  "nie", "tak", "już", "jeszcze", "tylko", "też", "bardzo", "bardziej",
  "to", "ten", "ta", "te", "tego", "tej", "tym", "tę", "tą", "tam", "tu", "tutaj",
  "kto", "co", "czego", "czemu", "gdzie", "jak", "dlaczego", "który", "która", "które",
  "się", "sobie", "sobą",
  "wszystko", "wszyscy", "coś", "nic", "ktoś", "nikt"
]);

export const ENGLISH_STOP_WORDS = new Set([
  // Articles & Determiners
  "the", "a", "an", "this", "that", "these", "those", "some", "any", "no", "every", "each", "either", "neither", "all", "both", "such", "own",
  // Pronouns
  "i", "you", "he", "she", "it", "we", "they", "me", "him", "her", "us", "them",
  "my", "your", "his", "its", "our", "their", "mine", "yours", "hers", "ours", "theirs",
  "myself", "yourself", "himself", "herself", "itself", "ourselves", "themselves",
  "who", "whom", "whose", "which", "what", "whoever", "whatever",
  // Prepositions
  "in", "on", "at", "by", "for", "with", "about", "against", "between", "into", "through",
  "during", "before", "after", "above", "below", "to", "from", "up", "down", "out", "off",
  "over", "under", "again", "further", "of", "upon", "within", "without", "across", "toward", "towards", "around", "among",
  // Conjunctions
  "and", "but", "or", "nor", "for", "yet", "so", "although", "because", "since", "unless", "until", "while", "if", "than", "whether", "though", "as",
  // Auxiliary / Modal verbs
  "be", "am", "is", "are", "was", "were", "been", "being",
  "have", "has", "had", "having",
  "do", "does", "did", "doing",
  "will", "would", "shall", "should", "can", "could", "may", "might", "must",
  // Common adverbs & contractions fragments
  "not", "no", "yes", "very", "too", "also", "just", "only", "now", "then", "here", "there",
  "when", "where", "why", "how", "more", "most", "other", "another", "same", "even", "still", "already", "well", "back", "much", "many",
  "don", "doesn", "didn", "won", "wouldn", "can", "couldn", "shouldn", "isn", "aren", "wasn", "weren", "hasn", "haven", "hadn", "ll", "ve", "re"
]);

export const RUSSIAN_STOP_WORDS = new Set([
  // Pronouns
  "я", "ты", "он", "она", "оно", "мы", "вы", "они",
  "меня", "тебя", "его", "её", "ее", "нас", "вас", "их", "него", "неё", "нее", "них",
  "мне", "тебе", "ему", "ей", "нам", "вам", "им", "нему", "ней", "ним",
  "мной", "мною", "тобой", "тобою", "нами", "вами", "ими", "ним", "ней", "ними",
  "себя", "себе", "собой", "собою",
  "мой", "моя", "моё", "мое", "мои", "моих", "моим", "моими", "моего", "моей", "моему",
  "твой", "твоя", "твоё", "твое", "твои", "твоих", "твоим", "твоими", "твоего", "твоей",
  "свой", "своя", "своё", "свое", "свои", "своих", "своим", "своими", "своего", "своей", "своему",
  "наш", "наша", "наше", "наши", "наших", "нашим", "нашими", "нашего", "нашей",
  "ваш", "ваша", "ваше", "ваши", "ваших", "вашим", "вашими", "вашего", "вашей",
  "этот", "эта", "это", "эти", "этого", "этой", "этому", "этим", "этих", "этими", "этом",
  "тот", "та", "то", "те", "того", "той", "тому", "тем", "тех", "теми", "том",
  "такой", "такая", "такое", "такие", "такого", "такой", "таким", "таких",
  "весь", "вся", "всё", "все", "всего", "всей", "всему", "всем", "всех", "всеми",
  "сам", "сама", "само", "сами", "самого", "самой", "самих", "самим",
  "кто", "что", "кого", "чего", "кому", "чему", "кем", "чем", "чём", "чей", "чья", "чьё", "чьи",
  "какой", "какая", "какое", "какие", "какого", "каких",
  "который", "которая", "которое", "которые", "которого", "которой", "которых", "которым", "которыми",
  "никто", "ничто", "никого", "ничего", "некого", "нечего", "кто-то", "что-то", "какой-то",
  // Prepositions
  "в", "во", "на", "с", "со", "к", "ко", "по", "из", "изо", "у", "от", "ото", "до", "за", "над", "надо",
  "под", "подо", "перед", "передо", "при", "про", "без", "безо", "для", "о", "об", "обо", "через", "между", "среди", "около", "после", "кроме", "вместо", "вокруг",
  // Conjunctions & Particles
  "и", "а", "но", "да", "или", "либо", "то", "ни", "не", "бы", "б", "ли", "же", "ж", "ведь", "вот", "вон", "уж", "уже", "ещё", "еще",
  "что", "чтобы", "чтоб", "как", "когда", "если", "хотя", "потому", "поэтому", "так", "тоже", "также", "только", "лишь", "даже", "пусть", "пускай", "будто", "словно", "чем",
  // Auxiliary / Common function verbs & adverbs
  "быть", "есть", "был", "была", "было", "были", "будет", "будут", "буду", "будешь", "будем", "будете", "будучи",
  "нет", "да", "очень", "здесь", "тут", "там", "туда", "сюда", "оттуда", "отсюда", "где", "куда", "откуда", "зачем", "почему",
  "теперь", "сейчас", "тогда", "всегда", "никогда", "иногда", "потом", "затем", "снова", "опять", "почти", "совсем", "более", "менее", "самый", "самая", "самое", "самые"
]);

export function getStopWords(lang: string): Set<string> {
  const normalized = lang.toLowerCase();
  if (normalized === 'es' || normalized === 'spanish') return SPANISH_STOP_WORDS;
  if (normalized === 'pl' || normalized === 'polish') return POLISH_STOP_WORDS;
  if (normalized === 'en' || normalized === 'english') return ENGLISH_STOP_WORDS;
  if (normalized === 'ru' || normalized === 'russian') return RUSSIAN_STOP_WORDS;
  return GERMAN_STOP_WORDS;
}
