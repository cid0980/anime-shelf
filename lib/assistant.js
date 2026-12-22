// What is typed to Mahiru, and what the shelf knows about a name. No screen code, no storage, no AI service.
import { namesOf, nearly, normalize, plain, searchTerms, shortName, similarity, tight } from './parse.js';
import { baseTitle, findOnShelf, spelledOut, watchedAll } from './shelf.js';

export const greeting = (hour = new Date().getHours()) =>
  hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 17 ? 'Good afternoon' : 'Good evening';

// Whole messages that ask for something other than a name. Anything else is taken to be an anime.
const COMMANDS = [
  ['greet', /^(hi+|hello|hey|hai|yo|good (morning|afternoon|evening))( there)?$/],
  ['thanks', /^(thank you|thanks|thank u|thx|ty)( so much| a lot| very much)?$/],
  ['bye', /^(bye+|good ?bye|see you|good ?night|gn)$/],
  ['howareyou', /^how are (you|u)( doing)?( today)?$/],
  ['who', /^(who (are|r) (you|u)|what('s| is) (your|ur) name|introduce yourself)$/],
  ['compliment', /^(you('re| are)|u r|ur) (so |very |really )?(cute|pretty|beautiful|kind|sweet|the best)$|^(i )?(love|like) (you|u)$/],
  ['help', /^(help|help me|what can (you|u) do|how (do|does) (this|it|you) work|what do you do)$/],
  ['films', /^how many (movies|films)( (have|did) i( watch(ed)?| seen)?)?( are (there )?(in|on) my (list|shelf))?( so far| in total)?$/],
  ['count', /^how many( anime| shows| series| titles)?( (did|have) (i|we)( watch(ed)?| seen| finish(ed)?)?| do (i|we) have( watched)?| (are )?(there )?(in|on) my (list|shelf)| are (there|watched))?( so far| till now| in total)?$|^(total|count|my count)$/],
  ['last', /^(what('s| is| was)? )?(the |my )?(last|latest|newest|most recent)( one| anime| show)?( (that )?i (watched|added|saw|finished))?$|^what did i (watch|see|add|finish) (last|recently)$|^(recently watched|last watched)$/],
  ['suggest', /^(suggest|recommend)( me)?( something| some| any| an?)?( new)?( anime| one| show)?( for me)?( to watch)?( next| tonight)?$|^(something|anything) new( to watch)?$|^give me (something|an anime|anime|a show)( new)?( to watch)?$|^new anime( for me)?$|^suggestions?$/],
  ['pick', /^what (should|can|could) i (watch|see)( next| now| today| tonight)?$|^pick( me)?( something| an? anime| one| a show)?( for me)?( to watch)?( next| tonight)?$|^(random( anime| one)?|surprise me|another one)$/],
  ['seasons', /^(is there |are there )?(a |any )?new (seasons?|sequels?)( for me| out)?( yet)?$|^(seasons|sequels)$|^what('s| is) new$/],
  ['yes', /^(yes|yeah|yep|yup|ya|yaa|ok|okay|sure|correct|right|that one|yes that( one)?|yes please|please do|add it|yes add it)$/],
  ['no', /^(no|nope|nah|not that( one)?|wrong one|wrong|no thanks?)$/],
  ['more', /^(next|more|show more|next page|next ones|the rest|continue)$/],
];

// Questions about everything that was watched, rather than about one name.
const GENRES = { action: 'action', adventure: 'adventure', comedy: 'comedy', funny: 'comedy', drama: 'drama', ecchi: 'ecchi', fantasy: 'fantasy', horror: 'horror', scary: 'horror',
  'magical girl': 'mahou shoujo', 'mahou shoujo': 'mahou shoujo', mecha: 'mecha', music: 'music', mystery: 'mystery', psychological: 'psychological', romance: 'romance', romantic: 'romance',
  'sci fi': 'sci fi', 'sci-fi': 'sci fi', scifi: 'sci fi', 'slice of life': 'slice of life', sports: 'sports', sport: 'sports', supernatural: 'supernatural', thriller: 'thriller' };
const G = `(${Object.keys(GENRES).join('|')})`;
const THINGS = '(?:anime|animes|shows?|ones?|series|titles?)';
const SEEN = "(?:(?:have|did) i (?:watch|watched|see|seen|finish|finished)|i(?: have|'ve|ve)? (?:watched|seen|finished))";
const GENRE_HAD = [
  new RegExp(`^how many ${G}(?: ${THINGS})?(?: (?:${SEEN}|do i have|(?:are )?(?:there )?(?:in|on) my (?:list|shelf)))?(?: so far| in total)?$`),
  new RegExp(`^(?:do|did) i (?:have|watch|watched|see|seen) (?:any |some )?${G}(?: ${THINGS})?$`),
  new RegExp(`^(?:which|what)(?: of)?(?: my)? ${THINGS} (?:is|are) ${G}$`),
];
const GENRE_WANTED = new RegExp(`^(?:(?:can|could) (?:you|u) )?(?:please |pls |plz )?(?:suggest|recommend)(?: me)?(?: (?:some|something|an?|any))?(?: (?:new|good|nice))? ${G}(?: ${THINGS})?(?: (?:to watch|for me))?(?: please)?$|^(?:any |some )?(?:good )?${G}(?: anime)? (?:suggestions?|recommendations?)$`);
const ON_LIST = "(?: (?:on|in) (?:my |the )?(?:list|shelf))?(?: (?:that )?(?:i(?:'ve| have)? |did i )(?:watch|watched|seen|finished))?";
const ASKED = [
  [{ intent: 'stats', about: 'time' }, /^how (?:many|much)(?: total)? (?:episodes?|hours?|days?|time)(?: of anime)?(?: (?:have|did) i (?:watch|watched|see|seen|spend|spent|waste|wasted)(?: (?:on|watching))?(?: anime| it)?)?(?: (?:in total|so far|till now|altogether|overall))?$|^how long (?:have i been watching|did i watch)(?: anime)?$|^(?:what(?:'s| is) )?(?:my )?(?:total )?(?:watch ?time|episode count|number of episodes)$|^(?:show )?(?:my )?(?:anime )?(?:stats|statistics)$/],
  [{ intent: 'stats', about: 'genre' }, /^(?:what(?:'s| is| are) )?(?:my )?(?:favou?rite|top|most watched) genres?$|^(?:which|what) genres? do i (?:watch|like|see)(?: (?:the )?most)?$/],
  [{ intent: 'stats', about: 'score' }, /^(?:what(?:'s| is) )?(?:my )?average (?:score|rating)$/],
  [{ intent: 'longest' }, new RegExp(`^(?:(?:what|which)(?:'s| is| was)? |show(?: me)? )?(?:the |my )?(?:longest|biggest)(?: ${THINGS})?${ON_LIST}$|^which ${THINGS} (?:has|had) (?:the )?most episodes$`)],
  [{ intent: 'oldest' }, new RegExp(`^(?:(?:what|which)(?:'s| is| was)? |show(?: me)? )?(?:the |my )?oldest(?: ${THINGS})?${ON_LIST}$`)],
  [{ intent: 'airing' }, /^(?:(?:which|what)(?: (?:of )?(?:my )?(?:anime|animes|shows?|ones?))?(?: (?:of|on|in) (?:my )?(?:list|shelf))? (?:is|are) |(?:is|are) (?:anything|any(?: of (?:my|them))?(?: anime| shows?)?) |(?:what'?s|anything) )(?:currently |still )?(?:airing|releasing|ongoing)(?: (?:right )?now| currently| this (?:season|week))?$|^(?:show |list )?(?:my )?(?:airing|ongoing) (?:anime|shows|ones)(?: now)?$/],
];
const SCORED = /^(?:which|what)(?: (?:anime|ones?|shows?))? (?:did|do|have) i (?:give|given|gave|rate|rated|score|scored)(?: an?)? (10|[1-9])(?: (?:out of 10|stars?)|\/10)?$|^(?:(?:show|list)(?: me)? )?(?:my )?(?:(?:anime|ones|shows) )?(?:i )?(?:rated|scored|gave) (10|[1-9])(?: (?:out of 10|stars?)|\/10)?$/;
const LENGTH = /^how many episodes (?:does|did) (.+?) have$|^how many episodes (?:are (?:there )?in|in|of|is|has) (?!there\b)(.+)$|^how long is (.+)$/;

/** What such a question asks for, if it is one. */
function questionAsked(bare) {
  const found = ASKED.find(([, pattern]) => pattern.test(bare));
  if (found) return { ...found[0] };
  const scored = bare.match(SCORED);
  if (scored) return { intent: 'scored', score: Number(scored[1] || scored[2]) };
  for (const pattern of GENRE_HAD) {
    const had = bare.match(pattern);
    if (had) return { intent: 'find', what: GENRES[had[1]], genre: true };
  }
  const wanted = bare.match(GENRE_WANTED);
  if (wanted) return { intent: 'suggest', genre: GENRES[wanted[1] || wanted[2]] };
  const length = bare.match(LENGTH);
  if (length) return { intent: 'length', name: (length[1] || length[2] || length[3]).replace(/ (?:have|did) i (?:watch|watched|see|seen)$/, '') };
  return null;
}

// Said about one anime: a score or a note to keep, what was kept, or something to know about it.
const HOWTO = /^(?:how (?:do|can|should) (?:i|we)|how do you|how to|where (?:do|can) i)(?: [a-z]+)?? (add|remove|delete|rate|score|change|rename|edit|back ?up|copy|export|restore|sort|import|paste|hide|sync|sign ?in)\b/;
const UNDO = /^undo(?: (?:that|it|this|the last (?:one|change)))?(?: please)?$|^(?:take|put) (?:that|it) back$/;
const RATE = /^(?:(?:can|could) (?:you|u) )?(?:please |pls |plz )?(?:rate|score|give|i (?:rate|score|gave|give)|i(?:'d| would) (?:rate|score|give)) (?!(?:me|us)\b)(.+?) (?:a |an |as )?(10|[1-9])(?: ?(?:\/ ?10|out of 10|stars?))?$|^(?:change|set) (.+?)(?:'s)? (?:score|rating) to (10|[1-9])$/;
const RATE_ASK = /^(?:please |pls |plz )?(?:rate|score) (?!(?:me|us)\b)(.+)$/;
const SCORE_OF = /^what (?:did i (?:give|rate|score)|(?:score|rating) did i give)(?: (?:to|for))? (.+)$|^(?:what(?:'s| is) )?my (?:score|rating) (?:for|of|on) (.+)$|^did i (?:rate|score|like) (.+)$|^is (.+?) (?:any )?good$/;
const NOTE_OF = /^(?:(?:what(?:'s| is)|show|read)(?: me)? )?(?:my |the )?note (?:on|for|of|about) (.+)$|^what did i (?:write|note) (?:about|on|for) (.+)$/;
const NOTE = /^(?:please )?(?:(?:add|put|write|save|make)(?: a| the| this)? )?note (?:to|on|for|about) (.+?)(?:\s*:\s+|\s+-\s+|\s+saying\s+|\s+that says\s+)(.+)$/i;
const NOTE_EMPTY = /^(?:please )?(?:add|put|write|save|make)(?: a| the)? note (?:to|on|for|about) (.+)$/i;
const ABOUT = /^what(?:'s| is| was) (.+?) about$|^what(?:'s| is) the story of (.+)$/;
const WHEN = /^when (?:was|did) (.+?) (?:released|release|come out|came out|air|aired|start|started|premiere|premiered)$|^(?:what|which) year (?:is|was|did) (.+?)(?: (?:from|released|come out|air))?$/;

function oneAsked(bare, polite) {
  const how = bare.match(HOWTO);
  if (how) return { intent: 'howto', what: how[1] };
  if (UNDO.test(bare)) return { intent: 'undo' };
  const noted = polite.match(NOTE);
  if (noted) return { intent: 'note', name: clean(noted[1]), text: noted[2].trim() };
  const empty = polite.match(NOTE_EMPTY);
  if (empty) return { intent: 'note', name: clean(empty[1]), text: null };
  const rated = bare.match(RATE);
  if (rated) return { intent: 'rate', name: rated[1] || rated[3], score: Number(rated[2] || rated[4]) };
  const toRate = bare.match(RATE_ASK);
  if (toRate) return { intent: 'rate', name: toRate[1], score: null };
  for (const [intent, pattern] of [['noteOf', NOTE_OF], ['scoreOf', SCORE_OF], ['about', ABOUT], ['when', WHEN]]) {
    const found = bare.match(pattern);
    if (found) return { intent, name: clean(found.slice(1).find(Boolean)) };
  }
  return null;
}

// "delete everything": not from a sentence, ever.
const WIPE = /^(?:(?:can|could|will|would) (?:you |u )?)?(?:please |pls |plz )?(?:delete|remove|clear|erase|wipe|reset)(?: out)? (?:everything|all(?: of)?(?: (?:them|it|my anime|anime))?|(?:my |the )?(?:(?:whole|entire|full) )?(?:anime )?(?:list|shelf))$/;
// "how many in 2024", "anime from 2019": the year it came out.
const YEAR = /^(?:(?:how many|which|what|show(?: me)?|list)(?: of)?(?: my| the| all)?(?: anime| ones?| shows?)?(?: (?:did|have) i (?:watch|watched|see|seen))?(?: (?:are|were|came out))? (?:from|in)|(?:my )?(?:anime|shows?) (?:from|in)) ((?:19|20)\d\d)$|^((?:19|20)\d\d) (?:anime|shows?)$/;
// "is jjk season 3 out", "is there a season 2 of dandadan", "frieren next season".
const OUT = /^(?:is|has) (?!there\b)(.+?) (?:out|released|airing|aired)(?: yet| already| now)?$|^when (?:is|does|will) (.+?) (?:come|coming|release[sd]?|air|airing|be out|be released)(?: out)?$/;
const FURTHER = /^(?:(?:is|are) there |any |got )?(?:a |any )?(?:(?:new|more|next|another) )?((?:season|part) \d+|seasons?|sequels?) (?:of|for|to) (.+)$|^(.+?) (?:new|next) (seasons?)(?: out)?$/;
const inOrder = name => name.replace(/^(?:the )?((?:season|part) \d+) of (.+)$/, '$2 $1');
// "fix my numbers": two anime with one number.
const RENUMBER = /^(?:(?:can|could|will|would) (?:you |u )?)?(?:please |pls |plz )?(?:(?:fix|correct|repair|sort out)\b.*\bnumber(?:s|ing)?\b|renumber\b)|\b(?:double|doubled|repeated) numbers?\b|\bnumbers? (?:are )?(?:used )?twice\b|\b(?:empty|missing|unused) numbers?\b|\bclose (?:the |up )?(?:number )?gaps?\b|\bgaps? in (?:my |the )?numbers?\b|\bnumbers? (?:is |are )?missing\b|^check (?:my |the )?numbers\b/;
// "join naruto movies", "why are the seasons separate": parts of one anime saved apart.
const JOIN = /^(?:(?:can|could|will|would) (?:you |u )?)?(?:please |pls |plz )?(?:join|merge|combine|group)\b|\b(?:seasons?|movies?|films?|parts?|ovas?|sequels?)\b.*\b(?:separate(?:ly|d)?|seperate(?:ly|d)?|apart|split|together)\b|\b(?:separate(?:ly|d)?|seperate(?:ly|d)?|split|apart)\b.*\b(?:seasons?|movies?|films?|parts?)\b|^(?:please )?(?:fix|arrange|organi[sz]e|clean(?: up)?) (?:my |the )?(?:anime )?(?:list|shelf|seasons?|movies)$/;
// "sort my list by name" changes the order of the shelf.
const SORT = /^(?:(?:can|could|will|would) (?:you |u )?)?(?:please |pls |plz )?(?:sort|order|arrange)(?: (?:my|the))?(?: (?:whole|entire|anime))*(?: (?:list|shelf|anime|them|it))?(?: (?:by|in|as|from))?(?: (?:my|the))? (?:(name|title|alphabet(?:s|ical(?:ly)?)?(?: order)?|a ?(?:-|to )?z)|(score|rating)s?|(year|release(?: year| date)?)|(newest|latest|recent|number)|(oldest))(?: (?:order|first|wise))?(?: please)?$/;
// What is left of such a sentence, if anything, is the anime meant.
const JOIN_WORDS = /\b(can|could|will|would|you|u|please|pls|plz|join|merge|combine|group|fix|arrange|organi[sz]e|clean|up|put|keep|saved|together|into|one|as|same|separate(ly|d)?|seperate(ly|d)?|split|apart|seasons?|movies?|films?|parts?|ovas?|sequels?|all|them|these|those|the|my|of|and|with|in|on|list|shelf|anime|animes|series|shows?|is|are|why|there|also|instead|inseted|not|just|like)\b/g;

// Asking to see part of the list: "list 10 to 50", "my last 5", "what am I watching".
const ASKING = '(?:(?:can|could|will|would) (?:you |u )?)?(?:please |pls |plz )?(?:(?:list|show|give|tell|display|see|print)(?: me)? |what(?:\'s| is| are)? (?:on |in )?)?(?:my |the |all )*';
const whole = body => new RegExp(`^${ASKING}(?:${body})(?: (?:list|anime|ones|shows))?(?: please)?$`);
const LISTS = [
  [{ status: 'planned' }, whole('plan(?:ned)?(?:[- ]to[- ]watch)?|to watch|watch ?list')],
  [{ status: 'watching' }, whole('watching')],
  [{ status: 'watching' }, /^what am i watching( now| right now| currently)?$/],
  [{ status: 'dropped' }, whole('dropped')],
  [{ top: true }, whole('(?:top|best|highest)(?:[- ](?:rated|scored))?|(?:top|best)(?: \\d+)?')],
  [{}, whole('(?:(?:whole|full|entire) )?(?:list|anime list|shelf)|everything|all(?: my)?(?: anime)?|watched(?: anime| ones)?|animes?')],
  [{ status: 'dropped' }, /^(?:what|which)(?: ones?| anime| shows?)? (?:(?:have|did) i drop(?:ped)?|i (?:have )?dropped)(?: so far)?$/],
  [{ status: 'dropped' }, /^how many (?:(?:have|did) i drop(?:ped)?|(?:are )?dropped)$/],
  [{ status: 'watching' }, /^how many (?:am i watching|are being watched)(?: now)?$/],
  [{ status: 'planned' }, /^how many (?:(?:are )?(?:in |on )?(?:my )?(?:planned|plan to watch|to watch)(?: list)?|do i plan(?: to watch)?)$/],
  [{ status: 'planned' }, /^(?:what|which)(?: ones?| anime| shows?)? (?:do|did|have) i plan(?:ned)?(?: (?:to|on) watch(?:ing)?)?$|^what(?:'s| is) left to watch$/],
  [{ top: true }, /^(?:show )?(?:my )?favou?rites?(?: anime| ones| list)?$|^what did i (?:rate|score) (?:the )?(?:highest|best|most)$|^which(?: ones?| anime)? did i (?:rate|score) (?:10|the highest|highest|best)$/],
];
// "which anime has a slime", "show my romance anime".
const FIND = /^(?:(?:can|could) (?:you|u) )?(?:which|what|show(?: me)?|list|find)(?: my| the| all)? (?:anime|ones?|shows?) (?:has|have|had|with|about) (?:a |an |the )?(.+?)(?: in (?:it|them))?$|^(?:show|list|give)(?: me)?(?: my| the| all)? (?!(?:me|my|the|all|your)\b)(.+?) (?:anime|ones|shows)$/;
const REMOVE = /^(?:(?:can|could|will|would) (?:you |u )?)?(?:please |pls |plz )?(?:remove|delete) (?!(?:all|everything|it|this|that|them)$)(.+?)(?: from (?:my |the )?(?:anime )?(?:list|shelf))?(?: please)?$/;
// "what is 797", "797th", "what is in my 797th", "show number 12": the anime with that number.
const NUMBERED = /^((?:(?:what|which)(?:'?s| is| was| anime is| one is)?|(?:show|tell|give)(?: me)?(?: what(?:'?s| is))?)(?: (?:in|on|at))?(?: (?:my|the))? )?((?:number|no|#) ?)?(\d{1,4}) ?(st|nd|rd|th)?(?: (?:anime|one|show|entry|place|position|number))?(?: (?:in|on) (?:my |the )?(?:list|shelf))?$/;
const FILLER = /\b(my|the|me|anime|animes|shows?|series|entries|ones|names?|can|could|will|would|you|u|please|pls|plz|i|i've|ive|watched|seen|have|were|are|was|is|what|which|of|that|on|in|from|list|lists|number|numbers|no|nos|watch)\b/g;
const LISTING = /\b(list|lists|show|give|display|print|tell|see|send|from|numbers?|nos?)\b/;
const RANGE = /(?:\bbetween (?:number |no |#)?(\d{1,4}) and (?:number |no |#)?(\d{1,4})\b|(?:#|\b)(\d{1,4}) ?(?:-|–|—|to|till|until|upto|up to|through|thru) ?(?:#|number |no )?(\d{1,4})\b)/;
const COUNTED = /\b(first|last|latest|newest|recent|oldest) (\d{1,4})\b/;
const only = (bare, match) => !bare.replace(match[0], ' ').replace(FILLER, ' ').trim() || LISTING.test(bare.replace(match[0], ' '));

function listAsked(bare) {
  const range = bare.match(RANGE);
  if (range && only(bare, range)) {
    const [a, b] = [Number(range[1] ?? range[3]), Number(range[2] ?? range[4])];
    return { intent: 'list', from: Math.min(a, b), to: Math.max(a, b) };
  }
  const counted = bare.match(COUNTED);
  if (counted && only(bare, counted)) return { intent: 'list', [['first', 'oldest'].includes(counted[1]) ? 'first' : 'last']: Number(counted[2]) };
  const found = LISTS.find(([, pattern]) => pattern.test(bare));
  return found ? { intent: 'list', ...found[0] } : null;
}

const DUPLICATES = /\b(duplicates?|duplicated|duplicacy|dupes?|double entr(y|ies)|(saved|added|written|listed|entered|there) (twice|two times|more than once)|(anime|names?|titles?|ones?) (twice|two times)|repeated (anime|names?|titles?|entries|ones)|repeats)\b/;

/** A sentence asking for something, rather than the name of an anime. */
export const isRequest = text => /^\s*(?:(?:hey |hi )?mahiru[ ,]+)?(?:(?:can|could|will|would) (?:you|u)\b|please\b|pls\b|plz\b|list\b|show\b|sort\b|filter\b|delete\b|remove\b|change\b|edit\b|i (?:want|need)\b|how (?:many|much)\b|(?:what|how|why|when|where|which|who) (?:is|are|do|does|did|can|should|would|was)\b)/i.test(plain(text));

// "add X", "I watched X", "plan to watch X", "I'm watching X". Only for statements: with a question mark it is a question.
const WATCHING = /^(?:please )?(?:i(?: am|'m|m)(?: now| currently| also)? watching (.+?)(?: now| right now| currently)?|i(?: have|'ve|ve)?(?: just| now)? started(?: watching)? (.+?)|(?:add|put) (.+?) (?:as|to|in) (?:my )?watching(?: list)?|mark (.+?) (?:as )?watching|(?:move|change|set|switch) (.+?) (?:to|as) (?:my )?watching(?: list)?)$/i;
const DROPPED = /^(?:please )?(?:i(?: have|'ve|ve)?(?: just)? (?:dropped|stopped watching|gave up on|given up on) (.+?)|(?:add|put) (.+?) (?:as|to|in) (?:my )?dropped(?: list)?|mark (.+?) (?:as )?dropped|(?:move|change|set|switch) (.+?) (?:to|as) (?:my )?dropped(?: list)?)$/i;
const PLAN = /^(?:please )?(?:(?:add|put|save|note) (.+?) (?:to|in|on) (?:my |the )?(?:plan(?:ned)?(?:[- ]to[- ]watch)?|watch ?list)(?: list)?|(?:add|put|save|note) (.+?) (?:to watch )?(?:for )?later|plan to watch (.+?)|(?:move|change|set|switch) (.+?) (?:to|as) (?:my )?(?:planned|plan to watch|watch ?list)(?: list)?)$/i;
const ADD = /^(?:please )?(?:(?:add|put|save|note down) (.+?)(?: (?:to|in|on) (?:my |the )?(?:list|shelf|watched(?: list)?))?(?: as (?:watched|seen|finished))?|mark (.+?) (?:as )?(?:watched|seen|done|finished)|i(?: have|'ve|ve)?(?: just| already| finally)? (?:watched|finished|completed) (.+?)|(?:move|change|set|switch) (.+?) (?:to|as) (?:my )?(?:watched|finished)(?: list)?)$/i;

// Words around a name, taken off one at a time.
const LEAD = [
  /^(?:the |that )?(?:one|anime|show) with (?:the |a |an )?/i,
  /^(hi|hey|hello)\b[\s,!]+(?=(mahiru|did|have|has|can|could|check|is|do)\b)/i,
  /^(ok|okay|so|um+|uh+|please|pls|plz)\b[\s,]+(?=(mahiru|did|have|can|could|check|search|find|tell|do)\b)/i,
  /^mahiru(-?chan|-san| san)?\b(\s*[,!:]\s*|\s+(?=(did|have|can|could|check|is|do|what|how)\b))/i,
  /^(can|could|will|would) (you|u) (please )?(check|tell me|see|find|look up|search)( if| whether| for)?\b[\s,]*/i,
  /^(please )?(check|search|look ?up|find out|tell me)( for| if| whether| about)?\b[\s,]+/i,
  /^(did|have|has|had|didn'?t|haven'?t) (i|we|you) (ever |already |not )?(watch|watched|see|seen|finish|finished|complete|completed)\b[\s,]*/i,
  /^(i|we)('?ve| have)? (ever |already )?(watched|seen|finished)\b[\s,]*/i,
  /^(do|does) (i|we|my (list|shelf)) have\b[\s,]*/i,
  /^(is|was|are) (?=.*\b(on|in) (my |the )?(list|shelf)\b)/i,
  /^(watched|seen)\b[\s,]+/i,
  /^(what|how) about\b[\s,]*/i,
  /^(when|what) (did|do|have) (i|we) (give|rate|score)d?\b[\s,]*/i,
  /^when did (i|we) (watch|see|finish)\b[\s,]*/i,
  /^(what|which) (number|score|rating) (is|was|did i give)\b[\s,]*/i,
];
const WRAP = [/^(this|that) (anime|show|series)\b( called| named| name)?[\s,:]*/i, /^the (anime|show|series) (called|named)\b[\s,:]*/i];
const WRAP_AFTER_LEAD = [/^(the )?(anime|show|series)\b( called| named| name)?([\s,:]+|$)/i, /^(called|named)\b[\s,:]+/i, /^any\b[\s,]+/i];
const TAIL = [/[\s,]+or not$/i, /\s+anime$/i, /\s+(on|in) (my |the )?(list|shelf)$/i, /\s+(yet|before|already|ever)$/i, /\s+(watched|seen)$/i, /[\s.,!]+$/];
const GENERIC = /^(it|this|that|this one|that one|this anime|that anime|the anime|anime|anime name|one|something|anything)$/i;

function clean(raw) {
  let name = String(raw || '').replace(/^[\s"',:]+|[\s"'?.!,]+$/g, '').trim();
  for (const pattern of WRAP) name = name.replace(pattern, '').trim();
  return GENERIC.test(name) ? '' : name;
}

/** {intent, name, status, parts} for one message. */
export function understand(text) {
  const typed = plain(text).replace(/[“”„«»]/g, '"').replace(/‘/g, "'").replace(/\s+/g, ' ').trim();
  const asks = /\?$/.test(typed);
  const bare = typed.toLowerCase().replace(/\bmahiru(-?chan| san|-san)?\b/g, ' ').replace(/[!.,…~?]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!bare) return { intent: 'greet' };
  const like = bare.match(/^(?:(?:suggest|recommend)(?: me)?(?: something| some anime| an anime| anime| one)?|something|anything|anime|shows?)(?: that is| that's)? (?:like|similar to) (.+)$/);
  if (like) return { intent: 'suggest', name: like[1] };
  for (const [intent, pattern] of COMMANDS) if (pattern.test(bare)) return { intent };
  if (WIPE.test(bare)) return { intent: 'wipe' };
  const order = bare.match(SORT);
  if (order) return { intent: 'sort', by: ['az', 'score', 'year', 'new', 'old'][order.slice(1).findIndex(Boolean)] };
  if (/^(?:please |pls |plz )?sort (?:my |the )?(?:anime )?(?:list|shelf|anime)(?: please)?$/.test(bare)) return { intent: 'sort', by: null };
  if (RENUMBER.test(bare)) return { intent: 'renumber' };
  if (DUPLICATES.test(bare)) return { intent: 'duplicates' };
  if (JOIN.test(bare)) return { intent: 'join', name: bare.replace(JOIN_WORDS, ' ').replace(/\s+/g, ' ').trim() };
  const question = questionAsked(bare);
  if (question) return question;
  const list = listAsked(bare);
  if (list) return list;
  const when = bare.match(/^what (?:did|have) i (?:watch|watched|see|seen|add|added|finish|finished) (today|yesterday)$/);
  if (when) return { intent: 'day', day: when[1] };
  const year = bare.replace(/\b(?:(?:from|in) )?(this|last) year\b/, (_, which) => `in ${new Date().getFullYear() - (which === 'last' ? 1 : 0)}`).match(YEAR);
  if (year) return { intent: 'year', year: Number(year[1] || year[2]) };
  const out = bare.match(OUT), further = bare.match(FURTHER);
  if (out) return { intent: 'out', name: clean(inOrder(out[1] || out[2])) };
  if (further) return { intent: 'out', name: clean(further[3] || (/\d/.test(further[1]) ? `${further[2]} ${further[1]}` : further[2])) };
  const sought = bare.match(FIND);
  if (sought) return { intent: 'find', what: (sought[1] || sought[2]).replace(/ (?:anime|ones|shows)$/, '') };
  const at = bare.match(NUMBERED);
  // Not a bare "86" or "No.6", which can be names: something has to say that a place on the list is meant.
  if (at && (at[1] || at[4] || /^(number|#)/.test(at[2] || ''))) return { intent: 'number', n: Number(at[3]) };
  const gone = bare.match(REMOVE);
  if (gone) return { intent: 'remove', name: gone[1] };
  const follow = bare.match(/^(?:(?:what|how) about |and )?(?:the )?((?:season|part) ?\d+|\d+(?:st|nd|rd|th) season|movies?|films?)$/);
  if (follow) return { intent: 'follow', name: follow[1] };

  const polite = typed.replace(/[\s.!]+$/, '');
  const one = oneAsked(bare, polite);
  if (one) return one;
  if (!asks) {
    for (const [status, pattern] of [['planned', PLAN], ['watching', WATCHING], ['dropped', DROPPED], ['watched', ADD]]) {
      const match = polite.match(pattern);
      if (!match) continue;
      const name = clean(match.slice(1).find(Boolean).replace(/\s+(yesterday|today|tonight|last night|just now)$/i, ''));
      if (name && !/^(it|this|that|them)( one)?$/i.test(name)) return { intent: 'add', status, name };
      if (status === 'planned' || status === 'watched') return { intent: 'yes' };
    }
  }

  const quoted = polite.match(/"([^"]+)"/) || polite.match(/(?:^|\s)'(.{2,}?)'(?=$|[\s?.!,])/);
  let name = polite.replace(/[?\s]+$/, ''), led = false;
  if (quoted) name = quoted[1];
  else {
    for (let again = true; again;) {
      again = false;
      for (const pattern of LEAD) {
        const next = name.replace(pattern, '').trim();
        if (next !== name) { name = next; led = again = true; }
      }
    }
    if (led) for (const pattern of WRAP_AFTER_LEAD) name = name.replace(pattern, '').trim();
    if (led || asks) for (const pattern of TAIL) name = name.replace(pattern, '').trim();
  }
  name = clean(name);
  const parts = name.split(/\s*,\s*|\s+and\s+|\s+\+\s+/i).filter(Boolean);
  return { intent: 'check', name, parts: parts.length > 1 ? parts : null };
}

const SEASON = /\b(?:(?:season|part|cour)\s*\d+|\d+(?:st|nd|rd|th)\s+season|s\d+|(?:second|third|fourth|final)\s+season)\b/gi;
export const withoutSeason = name => String(name).replace(SEASON, ' ').replace(/\s+/g, ' ').trim();

const ORDER = { watched: 0, watching: 1, dropped: 2, planned: 3 };
// Its own names, including another name written in brackets: "In the Land of Leadale (World of Leadale)".
// Worked out once per entry and per name: every question looks at the whole shelf.
const owned = new WeakMap(), formed = new Map();
const ownTitles = e => owned.get(e) || owned.set(e, [e.title, e.match?.en, e.match?.ro, ...searchTerms(e.title).filter(t => t.w === 0.95).map(t => t.q)].filter(Boolean)).get(e);
// and the names of its other seasons and films, which are the same anime.
const titlesOf = e => [...ownTitles(e), ...(e.parts || []).flatMap(p => [p.t, p.r])].filter(Boolean);
const forms = name => {
  let f = formed.get(name);
  if (!f) {
    if (formed.size > 8000) formed.clear();
    formed.set(name, f = [normalize(name), baseTitle(name)]);
  }
  return f;
};
const called = (titles, q) => titles.some(t => forms(t).some(f => f === q || f.replace(/ /g, '') === q.replace(/ /g, '')));
// Every typed word has to begin a word of a title: "ate" must not find "Steins;Gate".
const begins = (titles, words) => {
  const have = normalize(titles.join(' ')).split(' ');
  const joined = words.join('');
  return words.every(w => have.some(x => x.startsWith(w))) || (joined.length >= 4 && titles.some(t => tight(t).startsWith(joined)));
};
const oneSeries = list => {
  const bases = list.map(e => withoutSeason(baseTitle(e.title))).sort((a, b) => a.length - b.length);
  return bases.every(b => b === bases[0] || b.startsWith(bases[0] + ' '));
};
const initials = title => normalize(title).split(' ').map(w => w[0]).join('');

/** The season or film that was named, when the name isn't the anime's own. */
export function partNamed(e, name) {
  const q = normalize(name), words = q.split(' ');
  if (!e.parts || called(ownTitles(e), q)) return null;
  const others = e.parts.filter(p => p.id !== e.match?.id);
  const exact = others.find(p => called([p.t, p.r].filter(Boolean), q));
  if (exact || begins(ownTitles(e), words)) return exact || null;
  return others.find(p => begins([p.t, p.r].filter(Boolean), words)) || null;
}

/**
 * How sure the shelf is about a name.
 * exact: that is its title (or one of its seasons or films). covered: a later season of an "all seasons" entry.
 * partial: part of one series' title. many: part of several titles. close: only something like it. none.
 */
export function lookUp(name, list) {
  const q = normalize(name);
  const nothing = { kind: 'none', entries: [] };
  if (!q) return nothing;
  if (spelledOut(name)) { // "mha", "jjk"
    const found = lookUp(spelledOut(name), list);
    if (found.kind !== 'none' && found.kind !== 'close') return found;
  }
  const sure = (kind, entries) => ({ kind, entries, part: partNamed(entries[0], name) });
  const words = q.split(' ');
  const number = name.trim().match(/^(#)?\s*(\d+)$/);
  const numbered = number ? list.filter(e => e.n === Number(number[2])) : [];
  if (number?.[1]) return numbered.length ? { kind: 'exact', entries: numbered } : nothing;

  const { hits, close } = findOnShelf(name, list);
  const own = e => (called(ownTitles(e), q) ? 0 : 10) + ORDER[e.status];
  const exact = list.filter(e => called(titlesOf(e), q)).sort((a, b) => own(a) - own(b));
  if (exact.length) {
    const others = close || number ? [] : hits.filter(e => !exact.includes(e) && begins(ownTitles(e), words));
    return sure('exact', [...exact, ...others]);
  }
  // Still without its poster, and saved cut short: she needn't go online to know it.
  const short = list.filter(e => !e.match?.sure && nearly(e.title, name));
  if (short.length) return sure('exact', short);
  if (number) { // "86" is a title before it is a number
    const titled = list.filter(e => titlesOf(e).some(t => normalize(t).split(' ')[0] === number[2]));
    if (titled.length) return sure('partial', titled);
    return numbered.length ? { kind: 'exact', entries: numbered } : nothing;
  }
  const series = normalize(withoutSeason(name));
  if (series && series !== q) {
    const covered = list.filter(e => watchedAll(e) && called(titlesOf(e), series));
    if (covered.length) return { kind: 'covered', entries: covered };
  }
  if (!close) {
    const strong = hits.filter(e => begins(ownTitles(e), words) || (e.parts || []).some(p => begins([p.t, p.r].filter(Boolean), words)));
    if (strong.length) return sure(oneSeries(strong) ? 'partial' : 'many', strong);
  }
  if (/^\p{L}{3,6}$/u.test(q)) { // "aot", "opm"
    const short = list.filter(e => ownTitles(e).some(t => initials(t) === q || initials(baseTitle(t)) === q));
    if (short.length) return { kind: 'close', entries: short };
  }
  return hits.length ? { kind: 'close', entries: hits } : nothing;
}

const titled = media => [media.title?.english, media.title?.romaji].filter(Boolean);
/** Whether that is exactly the anime's own title, not only a nickname or the start of it. */
export const isTitle = (name, media) => called(titled(media), normalize(name));

/** Whether an AniList result is really called what was typed, by any of its names. */
export function sameName(name, media) {
  const q = normalize(name);
  return namesOf(media).some(n => forms(n).includes(q) || similarity(name, n) >= 0.9)
    || called(titled(media).map(shortName), q);
}
