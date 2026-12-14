// The built-in quest catalog. One line per quest:
// title|description|category|minutes|cost (0 free, 1 under $10, 2 under $30, 3 more)|with (s solo, f friends, b either)|where (i inside, o outside, b either)|energy 1-3|rarity (c, r, e, l)
const RAW = `Take the long way|Get somewhere you go all the time by a route you've never used.|Explore|30|0|b|o|1|c
Ride to the end of the line|Take a bus or train to its last stop, explore for an hour, then ride back.|Explore|180|1|b|o|2|e
Find the oldest building|Work out the oldest building near you and go see it in person.|Explore|60|0|b|o|2|r
Coin-flip walk|Walk for 30 minutes choosing every turn with a coin flip, then find your way back without a map.|Explore|60|0|b|o|2|r
The door you always pass|Go into a shop, café or building you've walked past a hundred times and never entered.|Explore|45|1|b|b|1|c
Mystery bus|Get on the next bus that comes, ride five stops, get off and look around.|Explore|90|1|b|o|2|r
Museum heist (legal)|Visit a museum and pick the one piece you'd steal. Explain your choice to someone.|Explore|90|1|b|i|1|r
Tourist in your own town|Do the number-one tourist activity in your city that you've never done.|Explore|180|2|b|o|2|e
Rooftop or hilltop|Find the highest public spot around and take in the view.|Explore|60|0|b|o|2|c
Library deep stacks|Wander the stacks of a library and leave with a book you'd never normally pick.|Explore|45|0|s|i|1|c
New neighborhood|Spend an afternoon in a neighborhood you've never walked around.|Explore|180|1|b|o|2|r
Road trip with no plan|Go somewhere at least two hours away with nothing planned past the first stop.|Explore|720|3|f|o|2|l
Day in a new city|Take a day trip to a city or town you've never been to.|Explore|720|3|b|o|2|l
Behind the scenes|Ask somewhere interesting (a bakery, a theater, a radio station) if you can see how it works.|Explore|60|0|b|i|2|e
Order the mystery item|At a restaurant, order the dish you know the least about.|Food|60|2|b|i|1|r
Cook a random country|Spin a globe or pick a country at random, then cook a dish from it.|Food|120|2|b|i|2|r
Fry quest|Try fries from three places in one day and crown a champion.|Food|180|2|f|o|2|e
One new ingredient|Buy an ingredient you've never used and make something with it.|Food|60|1|s|i|1|c
Real picnic|Pack a proper picnic, blanket included, and eat somewhere scenic.|Food|120|1|b|o|1|r
Solo diner breakfast|Eat breakfast alone at a diner with no phone, just people-watching.|Food|60|1|s|i|1|r
Make it from scratch|Make something you usually buy: bread, pasta, tortillas, dumplings or ice cream.|Food|150|1|b|i|2|r
Blind taste test|Blind taste-test three brands of the same snack with friends and rank them.|Food|30|1|f|i|1|c
Market mission|At a farmers market, ask a vendor how they make or grow something, then buy it.|Food|60|1|b|o|1|c
Dinner party for six|Host a sit-down dinner for six people with a menu you planned.|Food|300|3|f|i|2|l
Pancake art|Make pancakes shaped like something recognizable. Judges decide what it is.|Food|45|1|b|i|1|c
Spice level up|Eat one notch spicier than you're comfortable with. Water on standby.|Food|30|1|b|i|1|c
Dessert crawl|Hit three dessert spots in one evening and split everything.|Food|150|2|f|o|2|r
Host a game night|Invite people over for board or card games.|Social|180|1|f|i|1|r
Themed potluck|Organize a potluck where everyone has to follow a theme.|Social|180|1|f|i|2|e
New club, first meeting|Show up to a club or meetup you've never been to.|Social|60|0|s|i|2|r
Recreate an old photo|With friends, recreate an old photo of yourselves as exactly as you can.|Social|30|0|f|b|1|c
Ten-minute stranger|Have a real ten-minute conversation with someone you just met.|Social|20|0|s|b|2|r
Make plans with someone new|Swap contacts with someone new and actually make plans for a second hangout.|Social|60|0|s|b|3|e
Walk and talk|Call a friend instead of texting, and walk the whole time you talk.|Social|30|0|s|o|1|c
Text someone you miss|Message someone you haven't talked to in six months. Ask a real question.|Social|10|0|s|b|1|c
Interview an elder|Call an older relative and ask about their first job, first home and best day ever.|Social|45|0|s|i|1|r
Teach a skill|Teach a friend something you know how to do in 20 minutes.|Social|30|0|f|b|1|c
Movie marathon with a theme|Pick a theme, three films and snacks that match. Invite people.|Social|360|1|f|i|1|r
Karaoke one song|Sing one full song at karaoke, or in a room of friends.|Social|60|1|f|i|3|e
Start a group tradition|Start something your group will do every week or month, and do the first one.|Social|120|1|f|b|2|e
24 exposures|Take exactly 24 photos today like you had a film camera. No deleting, no retakes.|Creative|480|0|s|b|1|r
Shoe sketches|Sit somewhere public and sketch five pairs of shoes walking by.|Creative|30|0|s|b|1|c
Six-word stories|Write ten six-word stories and read your best one to someone.|Creative|20|0|b|i|1|c
One-page zine|Fold a single sheet into an 8-page zine about anything and give it away.|Creative|60|0|b|i|1|r
Soundtrack a walk|Build a five-song playlist for a specific walk, then take the walk.|Creative|45|0|s|o|1|c
Recreate a famous painting|Recreate a famous painting with whatever's in your room and take the photo.|Creative|45|0|f|i|1|r
Sixty-second film|Write, shoot and edit a 60-second film with friends, all in one day.|Creative|240|0|f|b|2|e
Chalk mural|Draw something big in sidewalk chalk, where chalk is allowed.|Creative|60|1|b|o|2|r
Song in an hour|Write and record a song in under an hour. Terrible is fine.|Creative|60|0|f|i|2|r
24-hour project|Start and finish something in 24 hours: a short story, a game, a mural, an album cover.|Creative|1440|0|b|b|3|l
Terrible commercial|Film a dramatic 30-second ad for a boring object you own.|Creative|30|0|b|i|1|c
Photo walk with a rule|Take a walk where you can only photograph one color.|Creative|45|0|b|o|1|c
Leave a note for a stranger|Write an encouraging note and leave it where a stranger will find it.|Kindness|15|0|s|b|1|c
Pay it forward|Pay for the order of the person behind you.|Kindness|15|1|s|b|1|r
Thank someone by name|Learn the name of someone who works where you eat or study, and thank them for something specific.|Kindness|10|0|s|b|1|c
Handwritten letter|Write a real letter to someone who mattered to you and mail it.|Kindness|45|1|s|i|1|r
Litter twenty|Bring a bag and pick up twenty pieces of litter on a walk.|Kindness|30|0|b|o|2|c
Donate a bag|Fill a bag with clothes or books you don't use and donate it today.|Kindness|60|0|s|b|2|c
Glowing review|Write a detailed, honest, positive review for a small local business you love.|Kindness|15|0|s|i|1|c
Bake and give away|Bake something and give most of it away to neighbors or classmates.|Kindness|120|1|b|i|2|r
Volunteer shift|Volunteer for a shift at a food bank, shelter, animal rescue or community garden.|Kindness|180|0|b|b|2|e
Secret helper|Do a chore for a roommate or family member without telling them.|Kindness|20|0|s|i|1|c
Phone in a drawer|Put your phone away for three waking hours. Write down what you did instead.|Challenge|180|0|s|b|1|r
Whole day unplugged|Leave your phone off from when you wake up until bedtime.|Challenge|900|0|s|b|2|l
Yes afternoon|For one afternoon, say yes to every reasonable invitation or suggestion.|Challenge|240|1|b|b|2|e
Stairs only|Take the stairs instead of every elevator and escalator for a whole day.|Challenge|480|0|s|b|2|c
The dreaded task|Finish one task you've been avoiding for a month. It absolutely counts.|Challenge|60|0|s|i|2|c
Three compliments|Give three specific, genuine compliments to three different people.|Challenge|30|0|s|b|2|r
Ask for the discount|Politely ask for a discount, upgrade or freebie somewhere. Win or lose, you asked.|Challenge|15|0|s|i|2|r
Early riser|Wake up an hour earlier than usual and use the hour for something you enjoy.|Challenge|60|0|s|b|2|c
Ten thousand by noon|Walk 10,000 steps before noon.|Challenge|240|0|s|o|3|r
Silent hour|Spend one hour with no talking, music, screens or reading. Just think.|Challenge|60|0|s|b|1|r
Comfort zone push|Do one thing today that makes you a little nervous, that's safe and kind.|Challenge|30|0|s|b|2|r
Watch the sunrise|Get somewhere with a view before dawn and watch the whole sunrise.|Nature|60|0|b|o|2|r
Shooting star watch|Find the darkest place you can safely reach and stargaze until you see a shooting star or 45 minutes pass.|Nature|60|0|b|o|1|r
Name five plants|Learn to identify five trees or plants on a route you take every day.|Nature|45|0|s|o|1|c
Find the water|Walk to the nearest river, lake, creek or beach and sit by it for 20 minutes.|Nature|60|0|b|o|1|c
Cloud census|Lie in the grass and find five shapes in the clouds.|Nature|20|0|b|o|1|c
New trail|Hike a trail you've never done.|Nature|180|0|b|o|3|r
Night listening walk|Take a walk after dark somewhere safe and count five sounds you'd never notice by day.|Nature|30|0|b|o|1|c
Plant something|Plant a seed, herb or houseplant and give it a name.|Nature|30|1|s|b|1|c
Golden hour|Walk in the hour before sunset and photograph the light.|Nature|60|0|b|o|1|c
Sunrise to sunset|Be outside for both the sunrise and the sunset on the same day.|Nature|720|0|b|o|2|e
Sleep under the stars|Camp out for a night, even if it's a backyard or a balcony.|Nature|720|1|b|o|2|l
Summit day|Hike to the highest point you can reach in one day.|Nature|480|0|b|o|3|l
Bird count|Sit outside for 15 minutes and count how many different birds you see.|Nature|20|0|s|o|1|c
Office hours, no homework|Visit a professor's office hours just to ask what they're researching.|Learn|30|0|s|i|2|r
Free public talk|Go to a free lecture or talk on a topic you know nothing about.|Learn|90|0|b|i|1|r
Learn to juggle|Learn to juggle three things for ten catches in a row.|Learn|60|0|s|b|2|r
Link chain|Open a random encyclopedia article, follow five links, then explain the chain to a friend.|Learn|30|0|s|i|1|c
New genre|Read 50 pages of a genre you never read.|Learn|90|0|s|b|1|c
Three knots|Learn three useful knots and tie each without looking.|Learn|20|0|s|i|1|c
Ten words abroad|Learn hello, thank you and eight more words in a language you don't speak. Use one on someone.|Learn|30|0|s|i|1|c
Find three constellations|Learn three constellations, then go outside and find them for real.|Learn|60|0|b|o|1|r
One magic trick|Learn one card or coin trick well enough to fool a friend.|Learn|60|0|s|i|1|r
Play one song|Learn to play one full song on an instrument, start to finish.|Learn|600|0|s|i|2|l
Fix something|Repair something broken instead of replacing it, with a video tutorial as your guide.|Learn|60|0|s|i|2|r
Costume, no explanation|Wear something ridiculous all day. Do not explain.|Chaos|480|0|b|b|1|r
Backwards meals|Eat dinner for breakfast and breakfast for dinner.|Chaos|30|1|b|i|1|c
Bench critic|Sit on five public benches and give each a written review out of 10.|Chaos|60|0|b|o|1|c
Cardboard creation|Build something wearable or sit-on-able out of cardboard.|Chaos|180|0|f|b|2|e
Paper plane cup|Hold a paper airplane distance contest. Losers fold the next round.|Chaos|30|0|f|b|1|c
Nature documentary|Narrate a friend's every move like a nature documentary for ten minutes.|Chaos|10|0|f|b|1|c
Ten-dollar thrift fit|Everyone gets $10 at a thrift store to build the most chaotic outfit. Group votes.|Chaos|90|1|f|i|2|r
Blanket fort night|Build a blanket fort and sleep in it.|Chaos|60|0|b|i|1|c
Scavenger hunt|Write a ten-item scavenger hunt for your friends and race to finish it.|Chaos|90|0|f|o|3|e
Dance it out in public|Dance to one full song somewhere public with a friend.|Chaos|5|0|f|o|3|r
Accent day|Talk in a dramatic movie-trailer voice for one full meal.|Chaos|30|0|f|i|1|c
Mini golf invent|Design and play a homemade mini golf course indoors.|Chaos|90|0|f|i|2|r`;

export const CATS = ['Explore', 'Food', 'Social', 'Creative', 'Kindness', 'Challenge', 'Nature', 'Learn', 'Chaos'];
export const RARITY = { c: { name: 'Common', xp: 50, weight: 60 }, r: { name: 'Rare', xp: 100, weight: 28 }, e: { name: 'Epic', xp: 200, weight: 10 }, l: { name: 'Legendary', xp: 500, weight: 2 } };

export const CATALOG = RAW.split('\n').map(line => {
  const [t, d, c, m, co, w, lo, en, r] = line.split('|');
  return { id: t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), t, d, c, m: +m, co: +co, w, lo, en: +en, r };
});
export const byId = new Map(CATALOG.map(q => [q.id, q]));
