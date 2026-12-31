/**
 * Fictional demonstration dataset for Pixel Society (development, demos and tests only).
 *
 * The 14 participants below are invented. They are not real people, and their workplaces, hobbies and anecdotes are
 * made up. Never mix this data with real questionnaire responses.
 *
 * `data/demo/participants.csv` (repository root) holds the same participants as a Google-Forms-style CSV export, in
 * the same order (data rows 1-14). Data rows 15-16 of that file are two extra fictional people who answered "No" to
 * agent consent; importers must skip them, so they are deliberately not listed here.
 *
 * Answers are plain ASCII and must stay identical to the CSV, because persona evidence quotes are matched verbatim.
 */

/** The 15 questionnaire questions, verbatim and in form order (question numbers 1-15). */
export const DEMO_QUESTIONS: readonly string[] = [
  "A teammate's part of a shared project is late and the deadline is tomorrow. What do you do?",
  'You are given a problem nobody on your team has seen before. How do you start?',
  'Two colleagues strongly disagree in a meeting and it is getting heated. What do you do?',
  'Your team must choose between a safe plan and a risky but exciting one. How do you decide?',
  'You are asked to lead a group of people you have never worked with. What are your first steps?',
  'A plan you prepared carefully fails right before launch. How do you react?',
  'Describe how you prefer to communicate when working closely with one partner.',
  'You have a creative idea that most people around you think is unrealistic. What do you do?',
  'What kind of tasks make you lose track of time because you enjoy them so much?',
  'How do you handle receiving critical feedback on your work?',
  'When working with a partner, how do you like to split responsibilities?',
  'You notice a shared space at work is messy and nobody takes care of it. What do you do?',
  'You must learn a completely new skill in one week. How do you approach it?',
  'What motivates you most when working on a team challenge?',
  "Describe a time you changed your mind after hearing someone else's view.",
];

/** A fictional respondent who consented to being simulated as an agent. */
export interface DemoParticipant {
  /** Unique display alias (2-12 characters). */
  alias: string;
  /** Agent consent. Always true: rows without consent are never imported. */
  consent: true;
  /** Separate consent to use a photo as the basis of a pixel-art character. */
  photoConsent: boolean;
  /** Answers to DEMO_QUESTIONS, in the same order (always 15). */
  answers: readonly string[];
  /** Deterministic seed for generating the character appearance (distinct, 101-114). */
  appearanceSeed: number;
}

/** The 14 fictional consenting participants, in CSV row order. */
export const DEMO_PARTICIPANTS: readonly DemoParticipant[] = [
  {
    alias: 'Ana',
    consent: true,
    photoConsent: true,
    appearanceSeed: 101,
    answers: [
      // Q1
      'First I would message them privately to find out exactly what is finished and what is not, without making it ' +
        'a big drama. Then I list the remaining pieces, estimate each one, and agree who takes what tonight. If it ' +
        'still does not fit, I tell our manager by 5 pm with a clear proposal, because a surprise the next morning ' +
        'helps nobody.',
      // Q2
      'I start by writing down what we actually know, what we are assuming, and what a good result would look like ' +
        'by a specific date. Then I break the problem into small steps that each have an owner. I am not comfortable ' +
        'jumping straight into solutions, so I sometimes ask a faster colleague to try a quick experiment while I ' +
        'finish the plan.',
      // Q3
      'I would suggest a ten-minute break, calmly, before anyone says something they regret. After the break I write ' +
        'the two positions on the whiteboard side by side, with the facts each one depends on. Usually the ' +
        'disagreement is about different assumptions, not about the people. If we still cannot agree, I propose a ' +
        'decision date and who will make the call, so the meeting can move on.',
      // Q4
      'I make a simple table: what each plan costs, what could go wrong, and what we would do if it did. My instinct ' +
        'is the safe plan, I admit that. But if the risky plan has a clear checkpoint where we can stop and fall ' +
        'back, I am happy to try it. What I will not do is choose the exciting option without a plan B written down.',
      // Q5
      'First, a short kickoff where everyone says what they are good at and what they would rather avoid. Then I ' +
        'share a one-page plan with milestones, roles, and how we will communicate, and I ask people to tear it ' +
        'apart before we commit. I also book a fifteen-minute check-in with each person in the first week. People ' +
        'relax when they know what is expected of them.',
      // Q6
      'Honestly, my stomach drops, because I put a lot of myself into plans. But I almost always have a plan B, so I ' +
        'take ten minutes, reread it, and adjust it to what actually broke. Last spring the venue for one of our ' +
        "training days flooded two days before, and we moved everything to a partner's office because the backup " +
        'list was already in my planner.',
      // Q7
      'I like a fixed rhythm: a short check-in at the same time every day and one shared list where we both write ' +
        'what we are doing and by when. I prefer to agree things in writing so nothing depends on memory. I am happy ' +
        'to talk through ideas, but I will usually end with, "So, who does what by Friday?"',
      // Q8
      'I turn it into a plan, because people usually call an idea unrealistic when they cannot see the steps. I ' +
        'write out the budget, the timeline and the risks, and I look for the smallest version we could try in two ' +
        'weeks. If the numbers still do not work after that, I accept it and keep the idea in my planner for later.',
      // Q9
      'Planning a multi-day hiking trip. I will spend a whole Sunday comparing routes, checking where we can refill ' +
        'water, working out daily distances and writing a backup route for bad weather. Building the schedule for a ' +
        'three-day conference at work does the same to me. When all the pieces finally fit into one clean timeline, ' +
        'it feels like finishing a puzzle.',
      // Q10
      'I ask for specifics, because vague feedback makes me uneasy and I start trying to fix everything at once. If ' +
        'someone says my plan is too rigid, I want to know which part and what they would change. I write the points ' +
        'down, sleep on them, and then decide what to adopt. It still stings a little when the comment is about ' +
        'something I missed.',
      // Q11
      'Clearly and early. We list every task, each pick the ones that suit our strengths, and split the leftovers ' +
        'evenly. I usually take the scheduling, the tracking and the boring admin nobody wants, and I am fine with ' +
        'that. What matters to me is that each task has exactly one owner, because "we will both do it" usually ' +
        'means nobody does.',
      // Q12
      'I propose a simple rota, one week each, and put it in the shared calendar with a reminder on Friday ' +
        'afternoons. I usually do the first week myself so it does not feel like I am handing out chores. In my last ' +
        'office the kitchen rota lasted almost a year before it slowly fell apart, and then we simply restarted it.',
      // Q13
      'I make a seven-day plan before I touch anything. Day one is for finding the best beginner material and ' +
        'defining what "good enough by Friday" means. Then each day has one small goal and a short practice test. I ' +
        'keep a log in my planner so I can see progress. My weakness is spending too long on the plan, so I give ' +
        'myself one hour for it, maximum.',
      // Q14
      'Seeing a complicated plan come together, honestly. I love the moment when every task on the board moves to ' +
        '"done" and the launch happens on the date we promised. I also care about the team not having to work late ' +
        'at the end, because that usually means the planning was good. A calm last day is my favourite kind of ' +
        'success.',
      // Q15
      'Last year I planned a full three-week schedule for testing a new registration process at work. A colleague ' +
        'suggested we just run it with five real attendees first and see what broke. I thought it was careless, but ' +
        'I agreed to try. We found two problems in one afternoon that my plan would have missed. Now I build quick ' +
        'trials into my plans.',
    ],
  },
  {
    alias: 'Kofi',
    consent: true,
    photoConsent: true,
    appearanceSeed: 102,
    answers: [
      // Q1
      "I'd call them straight away, not text, because a voice tells you so much more. Usually people go quiet when " +
        "they're stuck or embarrassed. Once I know where it's at, I'll pull in whoever can help tonight. I always " +
        'know someone! Last month a designer from one of the teams in our space rescued a slide deck with me at 9 ' +
        'pm, and I owed her lunch for a week.',
      // Q2
      "I ask around! Somebody somewhere has seen something close to it, even if nobody on my team has. I'll post a " +
        "question in our co-working space's community chat, grab coffee with two or three people who might know, and " +
        'bring what I hear back to the team. Half my job is knowing who to ask. Then we pick the most promising lead ' +
        'and try it.',
      // Q3
      "First I'd try to lower the temperature, maybe with a bit of humour, maybe just by saying, \"Okay, let's pause " +
        'for a second." Then I\'d catch each of them separately afterwards, over coffee, because people say much ' +
        "more one-to-one than in front of an audience. I've learned not to joke too early, though. I did that once " +
        "and it really didn't land.",
      // Q4
      'I ask the team which one gets them out of bed in the morning, because energy matters more than people admit. ' +
        "If everyone's buzzing about the risky plan, we'll work twice as hard to make it succeed. But I also check " +
        'with the quieter folks, since I can get carried away by the loudest voices, including my own. If the ' +
        'doubters have good reasons, we scale it down.',
      // Q5
      "Learn everyone's name on day one, and something about them that isn't work. I'd organise a long lunch or a " +
        "short walk, nothing awkward, just a chance to talk. Then I'd meet each person for a quick coffee to hear " +
        "what they're hoping for. Once people trust each other a bit, the actual planning goes much faster. " +
        'Relationships first, spreadsheets second!',
      // Q6
      "Deep breath, then I get on the phone. When our members' showcase night lost its sound system two hours before " +
        "doors opened, I called three people and one of them knew someone with speakers in his van. It wasn't " +
        "perfect, but the night happened and people still talk about it. I don't really panic, but I do talk very " +
        'fast when things go wrong.',
      // Q7
      "Lots of quick contact. I'm a voice-note person, honestly, and I'd rather have five short calls than one long " +
        'email thread. I like to think out loud with my partner, bounce ideas, laugh a bit. I know not everyone ' +
        "works that way, so I always ask early how they prefer to talk, and I try to respect it even when I'm " +
        'itching to call.',
      // Q8
      'I find the two or three people who get excited about it and start with them. If I can get a small group to ' +
        "try it, the rest usually come round once they see it working. That's how our Friday skill-swap lunches " +
        "started: everyone said nobody would come, and the first one had eight people. Now it's forty. Momentum " +
        'convinces people better than arguments.',
      // Q9
      "Hosting things. Give me a room full of people who don't know each other yet and I'm in my element. I run a " +
        'Sunday five-a-side football group, and organising the teams, the snacks and the chat afterwards is my ' +
        'favourite part of the week. Introducing two people who end up working together is the best feeling in the ' +
        'world.',
      // Q10
      "My first reaction is to explain myself, which I'm working on. Now I try to just say thank you and ask one " +
        'follow-up question. Last year my manager told me I promise too many things to too many people, and it hurt ' +
        'because it was true. I started writing my commitments down, and I say no a bit more often now.',
      // Q11
      'I usually take everything that involves talking to people: stakeholders, updates, getting help, chasing ' +
        "answers. I'm happiest when my partner takes the deep focused work, because I'm honestly not the best at " +
        "sitting still for four hours. We agree who owns what, but I'm flexible. If they're drowning, I'll jump in " +
        'on anything, even spreadsheets.',
      // Q12
      "I'd turn the clean-up into a small event. Music on, some snacks, thirty minutes on a Friday afternoon, and " +
        "I'd personally ask a few people to join. At our space we did a 'clean and pizza' hour and people actually " +
        "came. It's never really about the mess, it's about nobody feeling like it's their job. Make it social and " +
        'it gets done.',
      // Q13
      'Find someone who already knows it and buy them lunch! I learn fastest by watching a person do it and asking a ' +
        "hundred questions. Then I practise in front of people early, even if I'm bad, because it pushes me. When I " +
        'had to learn basic video editing in a week, a member of our space gave me two evenings and I made our ' +
        'launch video.',
      // Q14
      'The people, every time. I love that feeling when a group of strangers turns into a team that jokes together ' +
        'and covers for each other. Winning is nice, but celebrating together afterwards is what I remember. If the ' +
        "team is having fun and talking openly, I've got energy for days.",
      // Q15
      'I used to run brainstorms as big, loud sessions where everyone shouts ideas. A quieter colleague suggested we ' +
        'write ideas silently for ten minutes first. I thought it would kill the energy, but we got twice as many ' +
        'ideas, and some of the best came from people who rarely speak up. I still love the loud part, but now it ' +
        'comes second.',
    ],
  },
  {
    alias: 'Meera',
    consent: true,
    photoConsent: false,
    appearanceSeed: 103,
    answers: [
      // Q1
      'I would send them a private message rather than raise it in the group chat, and ask what is done and what is ' +
        "left. Then I'd look at the remaining work honestly: what can be finished tonight, and what needs to be " +
        "flagged. I tend to quietly pick up the analysis parts myself. I'm not great at confronting people, so I try " +
        'to keep it practical.',
      // Q2
      "I start by collecting whatever data exists, even if it's messy, and writing a short note: what we know, what " +
        "we suspect, and what we don't know at all. I like to spend an hour alone with it before any meeting. " +
        'Usually a pattern shows up once I plot it. Then I share the note, because people respond better to ' +
        'something written than to me thinking out loud.',
      // Q3
      "Honestly, I'm not the person who steps in loudly. I usually wait, and if it continues, I ask a factual " +
        'question, something like, "Can we check what the numbers actually say?" That sometimes cools things down. ' +
        'Afterwards I might write a short summary of both positions and send it to both of them. It feels less ' +
        'confrontational for me, and people often reply more calmly in writing.',
      // Q4
      'I try to put rough numbers on it: how likely is each plan to work, and what does failure cost us? Often the ' +
        'risky plan looks better once you estimate it properly, and sometimes the safe plan is not as safe as people ' +
        "assume. I'm usually more cautious than the group, so I deliberately ask someone to argue for the risky side " +
        'before we decide.',
      // Q5
      "This is not my natural role, so I prepare a lot. I'd meet each person one-to-one first, because I listen " +
        "better in small conversations, and I'd note down what each of them is good at. Then I'd share a short " +
        "written plan rather than give a speech. I've learned that people don't need me to be loud; they need me to " +
        'be clear and available.',
      // Q6
      'I go quiet for a few minutes while I work out exactly what failed. People sometimes read that as panic, but ' +
        "I'm really just sorting through it. Once I know whether it's one broken piece or the whole approach, I " +
        'suggest the smallest fix that gets us to launch. Afterwards I write a short note on what we missed, so it ' +
        "doesn't happen twice.",
      // Q7
      "I prefer written communication for most things: a shared document and short messages I can answer once I've " +
        "thought about them. I don't mind calls, but I need an agenda, even a two-line one. With a close partner I'm " +
        "more relaxed, and I'll share half-finished thoughts. I just ask them not to expect an instant answer to " +
        'complicated questions.',
      // Q8
      'I gather evidence quietly. Once I suggested that we could predict late deliveries from a few simple signals, ' +
        'and people thought it was too ambitious. I spent two weeks of spare time building a rough model, and it ' +
        'caught most of the late orders. I presented it as "probably wrong somewhere, please check it," which made ' +
        'people more willing to look.',
      // Q9
      "Cleaning a messy dataset, oddly. Matching up two lists that don't quite agree, finding out why the totals are " +
        "off by three, that kind of thing. I look up and two hours are gone. Outside work it's cryptic crosswords; I " +
        'do one every evening and refuse to look at the answers until the next day, even when one clue bothers me ' +
        'all night.',
      // Q10
      "I need a little time with it. My first reaction is usually silence, and I'd rather read written feedback " +
        "twice than respond on the spot. Once I understand the reasoning, I'm grateful, especially when someone " +
        'finds a mistake in my numbers before a client does. What I find harder is vague feedback like "make it more ' +
        'engaging," because I don\'t know what to change.',
      // Q11
      "I'm happiest taking the research and analysis and letting my partner present it, since they're usually more " +
        'comfortable in front of a room. We agree on the questions together at the start and check in every couple ' +
        'of days in writing. I do try to present sometimes, because I know I need the practice, but I prefer it when ' +
        'the split plays to our strengths.',
      // Q12
      "I usually just tidy it myself, quietly, because it's quicker than starting a discussion. If it keeps " +
        'happening, I notice when it gets messy, for example always after the Thursday team lunch, and I mention ' +
        'that pattern in a short message. People respond better to a specific observation than a general complaint. ' +
        "I'll admit I sometimes tidy and then feel a bit resentful.",
      // Q13
      'I read first. I find the best structured introduction, take notes by hand, and try small exercises every ' +
        "evening. By day three I want to make something real, even if it's tiny. When I had to learn a new " +
        'statistics tool in a week, I rebuilt one of my old reports in it, because I already knew what the right ' +
        'answer should be.',
      // Q14
      'Getting to an answer that is actually right, not just convincing. I enjoy a team challenge when people share ' +
        "what they know and we combine it carefully. I'm also motivated when my quiet work turns out to matter, when " +
        "someone uses a number I checked to make a real decision. I'm not very motivated by competition itself.",
      // Q15
      'I once built a forecast that assumed orders arrived evenly through the month. A colleague from the warehouse ' +
        'told me that customers actually bunch their orders into the last week. I was a bit defensive, since my ' +
        'model looked fine on paper, but I spent a few days on the warehouse floor watching how orders came in. She ' +
        'was right, and the new forecast was much better.',
    ],
  },
  {
    alias: 'Jun',
    consent: true,
    photoConsent: true,
    appearanceSeed: 104,
    answers: [
      // Q1
      "First I'd check in with them as a person, not just about the task. Something has usually gone wrong, and " +
        "pressure alone won't fix it. Then I'd offer to sit with them for an hour and work through it together, " +
        "splitting what's left. If they're overwhelmed, I'd rather we ask for a short extension honestly than have " +
        'them stay up all night alone.',
      // Q2
      "I gather the team and ask everyone what they've seen that is even slightly similar. Newer people often have " +
        'fresh ideas, so I make sure they speak first, before the experienced voices take over. Then we pick one ' +
        "small thing to try and agree to compare notes by the end of the day. I'd rather we learn together than have " +
        'one hero solve it.',
      // Q3
      "I'd calmly ask each of them to explain the other person's point in their own words before going further. It " +
        'sounds simple, but it changes the mood quickly. When people feel understood, they stop raising their ' +
        "voices. If it's still heated, I'd suggest we continue later, and I'd check in with both of them afterwards, " +
        'separately, because these moments can stay with people.',
      // Q4
      'I ask what we would learn from each option, because a team that never takes a risk never grows. If the risky ' +
        "plan fails, will we still be okay, and will people feel safe to try again? If yes, I'm in favour. But I " +
        "don't push people into something they're scared of; I'd rather find out what support would make them " +
        'comfortable with it.',
      // Q5
      "I'd spend the first week listening. I'd sit down with each person and ask what they're proud of, what " +
        "frustrates them, and what they'd like to get better at. Then I'd look for small early wins that let each " +
        'person show their strengths. Coaching kids at my table tennis club taught me that confidence comes first ' +
        'and technique comes later.',
      // Q6
      'I keep my voice calm, because the team watches how the leader reacts. Then we look at what we can still save ' +
        'and split the work. Afterwards, never on the same day, we talk about what happened without blaming anyone. ' +
        'I admit I sometimes take on too much myself in those moments, when I should be trusting the team more.',
      // Q7
      'I like a regular one-to-one, even just twenty minutes a week, where we talk about how the work feels and not ' +
        "only what's done. I ask a lot of open questions, maybe too many. I'm happy with messages for quick things, " +
        "but anything sensitive I'd rather discuss face to face or on a call, so the tone doesn't get lost.",
      // Q8
      "I'd quietly ask a few people what would make it more realistic, instead of defending it. Usually their doubts " +
        "point to the weak spots. Once I've fixed those, I share it again, and I make sure the people who helped get " +
        "credit. At my club I wanted the older kids to coach the younger ones. Everyone said it wouldn't work. It's " +
        'now our best session of the week.',
      // Q9
      'Teaching. Sitting with a new colleague on our support team and watching them suddenly understand something ' +
        "they've struggled with all week, that's when I forget about the clock. On Saturday mornings I coach at a " +
        'youth table tennis club, and three hours disappear like ten minutes. I also enjoy writing little training ' +
        "guides, though I'm slow at it.",
      // Q10
      'I try to receive it the way I hope my trainees receive mine: say thank you, ask for an example, then think. ' +
        "I'm usually fine with it. The hardest feedback I got was that I'm too soft, that I avoid saying difficult " +
        "things to people. That one stayed with me, and I've been practising being kind and direct at the same time.",
      // Q11
      "I ask my partner which parts they'd like to stretch themselves on, as well as what they're already good at. " +
        "Sometimes I'll take the part they find boring so they can try something new. We check in briefly every day. " +
        "I do need to watch that I don't end up quietly doing their half, which is an old habit of mine.",
      // Q12
      "I'd start cleaning it myself and invite whoever is nearby to help for ten minutes. People join in more than " +
        "you'd expect when you just start. Then I'd bring it up kindly at the next team meeting and ask the group " +
        "how they'd like to keep it tidy. If the idea comes from them, they actually follow it.",
      // Q13
      "I'd find someone who's good at it and ask for one session, then practise every day, and by day five I'd try " +
        'to teach a small part of it to someone else. Teaching is the fastest way I know to find the gaps in my own ' +
        "understanding. I'd also accept being clumsy for a week, which is something I remind my trainees about all " +
        'the time.',
      // Q14
      "Seeing someone on the team do something they didn't think they could. A quiet new colleague presenting for " +
        'the first time, or a kid at the club winning their first match. The overall result matters, of course, but ' +
        'what stays with me is how people grow during the challenge.',
      // Q15
      "A trainee once told me, very politely, that my daily check-ins felt like I didn't trust her. I'd thought I " +
        'was being supportive. It was hard to hear, but she was right: she needed space to make mistakes on her own. ' +
        'I switched to an open office hour that people could choose to use, and she flourished. I ask every new ' +
        'person about this now.',
    ],
  },
  {
    alias: 'Mateo',
    consent: true,
    photoConsent: true,
    appearanceSeed: 105,
    answers: [
      // Q1
      "Honestly? I'd just jump in. Message them, ask what's left, and grab a piece of it myself tonight. No point " +
        "making a big deal of who's late when the clock is ticking. We can talk about why it happened next week. " +
        "I've done plenty of late nights at the venue fixing things an hour before doors open, so it doesn't scare " +
        'me much.',
      // Q2
      'I try something. Anything small. Poking at it tells me more than an hour of discussion. At the venue, when a ' +
        "sound problem shows up that nobody's seen before, I start swapping cables one by one until something " +
        "changes. It's not elegant, and I've wasted time doing it, but you learn the shape of a problem by touching " +
        'it.',
      // Q3
      "I'd probably crack a small joke to break the tension, then suggest we try both ideas quickly instead of " +
        'arguing. Improv taught me that "yes, and" beats "no, but" almost every time. If they\'re still at it, I\'d ' +
        "say we've got other stuff on the agenda and suggest they take it to a coffee. Not everything needs to be " +
        'solved in the room.',
      // Q4
      "Risky and exciting, most of the time, as long as there's a way to change course halfway. Safe plans get " +
        "boring and people stop paying attention, which is its own kind of risk. That said, I've learned to listen " +
        "when the careful people on the team say something's genuinely dangerous. They've saved me more than once.",
      // Q5
      "I'd skip the long kickoff slides and do something together on day one, even something tiny, like setting up a " +
        'room or solving a quick problem. You learn more about people in thirty minutes of doing than in two hours ' +
        "of introductions. Then I'd figure out who likes structure and let them build some, because that's not my " +
        'strength.',
      // Q6
      "This is kind of where I'm at my best, weirdly. Once the plan's gone, everyone's improvising anyway, and I'm " +
        'comfortable there. I\'d ask, "What do we actually still have?" and build from that. Last summer our ' +
        "headline act's equipment didn't arrive, so we borrowed gear from the opening band and rewired the whole " +
        'stage in forty minutes.',
      // Q7
      'Face to face if possible, or quick messages throughout the day. I hate long formal emails. I like thinking ' +
        "out loud and bouncing things back and forth, almost like a rehearsal. The one thing I've learned is to " +
        'write down what we agreed at the end, because otherwise I forget and my partner ends up remembering for ' +
        'both of us.',
      // Q8
      'I build a scrappy version and show people instead of explaining it. Ideas sound unrealistic in a meeting and ' +
        'totally normal when you can see them. For our improv group I wanted a show where the audience sends ' +
        'suggestions to a big screen from their phones. Everyone groaned. I rigged up a rough version with a laptop ' +
        "and a projector, and now it's our most popular night.",
      // Q9
      "Jamming with friends, for sure. Hours vanish. At work it's the sound check when the room is empty and I'm " +
        'tuning everything until it sounds just right. Improv rehearsals too: two hours of making stuff up and I ' +
        "come out buzzing. Anything where I'm reacting in the moment instead of following a script.",
      // Q10
      "I take it pretty well in the moment, maybe too lightly. I'll laugh, say fair point, and move on. The problem " +
        'is I sometimes forget to actually change anything. So now I ask people to send it in a message, or I ' +
        'scribble it on the back of a set list, which our stage manager finds hilarious. The repeated feedback about ' +
        'my documentation is probably fair.',
      // Q11
      "Loosely. We figure out roughly who does what, then swap as things change. I don't like rigid splits because " +
        "the work never goes the way you expect. I'm good at the live, messy, last-minute bits; I need a partner " +
        "who's good at keeping track. When I've worked with someone just like me, things got exciting and slightly " +
        'chaotic.',
      // Q12
      "I'd just clean it while I'm there, music on, five minutes, no speeches. Not a big deal. If it keeps " +
        "happening, I'd start a habit with whoever's around, like a two-song tidy at the end of the day. Rules and " +
        'rotas never really stick with me, but a habit with music sometimes does.',
      // Q13
      "Jump in on day one and start doing the real thing badly. I learn by messing up and fixing it. I'd ask someone " +
        "to watch me for ten minutes and tell me the three worst habits I'm forming. I probably skip the theory too " +
        "much, and sometimes I have to go back and unlearn something, but I'm rarely bored.",
      // Q14
      'The not-knowing. When the challenge is new and nobody is sure what will happen, I come alive. I love the ' +
        "moment a team starts building on each other's ideas without overthinking. Also, honestly, the story " +
        'afterwards: the time we almost failed and pulled it off is worth more than ten smooth projects.',
      // Q15
      'For years I thought cue sheets were a waste of time for small shows. Our new stage manager insisted on one ' +
        'for a busy night, and I went along with it, grumbling. The show ran so smoothly that I actually got to ' +
        'enjoy it. I still improvise plenty, but now I write the cue sheet first and improvise on top of it.',
    ],
  },
  {
    alias: 'Ingrid',
    consent: true,
    photoConsent: false,
    appearanceSeed: 106,
    answers: [
      // Q1
      "I'd ask for an honest status, not a hopeful one. What is actually finished, and what has been tested? Then " +
        "I'd tell the people waiting for it the truth early, rather than at midnight. If we can ship a smaller " +
        "version that really works, I'd rather do that than ship everything half-broken. Late is annoying. Broken is " +
        'worse.',
      // Q2
      'Before solving it, I question it. Is this really new, or does it just look new? Can I reproduce it reliably? ' +
        'I try to make it happen again on purpose, because a problem you can trigger is a problem you can ' +
        'understand. I write down every assumption, then try to prove each one wrong. Slow at first, faster later.',
      // Q3
      'I\'d interrupt with a boring question: "What exactly do you disagree about?" Very often two people are ' +
        "arguing about different things. Once it's narrowed down to one claim, I ask what evidence would settle it. " +
        "That usually cools things, because it moves the fight from people to facts. I'm not always tactful, though, " +
        "and I've been told I can sound like a judge.",
      // Q4
      'I ask what the worst realistic outcome is for each, and whether we could survive it. Exciting is not an ' +
        'argument. Neither is safe, by the way; safe plans fail too, just more quietly. If the risky plan has a ' +
        "cheap way to test the main assumption first, I'm happy to try it. If it's all hope, I'll say so.",
      // Q5
      "I'd ask them what went wrong in their last project. People are surprisingly honest about that, and it tells " +
        'me where the real problems are. Then I\'d agree on what "done" means, in writing, because most team ' +
        "friction I've seen comes from different definitions of done. I'm not a natural cheerleader, so I'd pair up " +
        'with someone who is.',
      // Q6
      'Annoyed, briefly. Then I want to know exactly what failed, because guessing makes it worse. I resist the urge ' +
        'to say "I flagged this" even when I did. We decide: fix it properly, ship without the broken part, or ' +
        "delay. Any of those can be right. What's never right is pretending it works and hoping nobody notices.",
      // Q7
      "Direct and specific. If something in my work is wrong, tell me plainly, and I'll do the same for you. I " +
        'prefer short written notes with examples over long meetings. One thing I always ask a partner: please ' +
        "disagree with me out loud. I'd rather have an argument on Tuesday than a surprise on Friday.",
      // Q8
      "I test it on myself first, because I'm sceptical of my own ideas too. If it survives my attempts to break it, " +
        'I bring evidence, not enthusiasm. I once proposed that users of the booking app I test could fix their own ' +
        "booking mistakes instead of calling support. People said they'd make a mess. We ran a small trial with " +
        'fifty users, and support calls actually dropped.',
      // Q9
      'Hunting down a bug that only happens sometimes. The ones that appear on Tuesdays but not Wednesdays, that ' +
        "kind of thing. I'll stay late without noticing. Escape rooms do the same to me; my friends say I'm " +
        'insufferable because I check every drawer twice. Anything with a hidden cause and a clear way to prove I ' +
        'found it.',
      // Q10
      "I prefer it blunt. Show me the example and I'll usually agree quickly, because I care more about the work " +
        'being right than about being right myself. What irritates me is criticism without evidence, like "it feels ' +
        'wrong." Then I keep asking questions until I understand, which people sometimes read as arguing. I\'m ' +
        'trying to soften that.',
      // Q11
      "Each of us owns our parts, and we review each other's work before it goes anywhere. I like that " +
        "cross-checking a lot. I tend to take the testing and the risk list, and I'm happy for my partner to take " +
        'the more visible, creative pieces. We agree at the start who has the final say if we disagree.',
      // Q12
      "I'd ask who is supposed to look after it. Usually the answer is everyone, which means nobody. So I'd propose " +
        'one clear rule, for example nothing left in the sink overnight, and then check after a month whether it ' +
        "actually helped instead of assuming it did. I'd also clean it once myself, so I'm not just the person who " +
        'complains.',
      // Q13
      "I'd find out how people usually fail at it and practise those parts first. Then I'd test myself daily with " +
        'real tasks, not just tutorials, because tutorials make you feel more competent than you are. By the end of ' +
        "the week I'd want someone experienced to check my work, critically. I don't trust my own sense of progress " +
        'much.',
      // Q14
      'Making something that actually works, not something that just looks good in a demo. I like teams that are ' +
        'honest about problems early. When everyone can say "this is broken" without drama, the work gets so much ' +
        'better. I also enjoy the small moment when a fix I pushed for prevents a real failure later.',
      // Q15
      'I argued hard against releasing a feature with a known bug. Our product manager showed me that the bug only ' +
        "affected a rare setting, and that hundreds of customers were waiting for the feature. I still didn't love " +
        'it, but her data was better than my instinct. We released with monitoring in place, and nobody ever hit the ' +
        'bug. Fair enough.',
    ],
  },
  {
    alias: 'Tomek',
    consent: true,
    photoConsent: true,
    appearanceSeed: 107,
    answers: [
      // Q1
      "Find out what's missing and what the smallest version is that still does the job. Then split it and get it " +
        "done. I don't care whose fault it is the night before a deadline; that's a conversation for next week. I'd " +
        "rather hand in something solid and simple than something fancy that isn't finished.",
      // Q2
      'Look for the quickest way to make it stop hurting, then understand it properly. In IT, if the office printer ' +
        "won't print an hour before a client meeting, people need a workaround in ten minutes, not a theory. So I " +
        "find a workaround first, write it down, and dig into the actual cause when there's less pressure. Sometimes " +
        'the workaround becomes the solution.',
      // Q3
      "I'd try to get them to agree on a test. \"You both think your way is better. Fine, let's try each for a day " +
        "and see.\" Arguing about hypotheticals wastes everyone's time. If it's personal and not about the work, I " +
        'stay out of it in the meeting and maybe have a quiet word with each of them afterwards.',
      // Q4
      "Which one can we actually deliver with the people, time and tools we have? That's my first question. An " +
        "exciting plan that needs three extra people we don't have is a fantasy. If the risky plan is doable, I'm " +
        'fine with it. I just want someone to have looked at the practical details before we get carried away.',
      // Q5
      "I'd ask what's annoying them right now and fix one of those things in the first week. Nothing builds trust " +
        "faster than making someone's day easier. Then I'd sort out the basics: where we keep things, how we talk, " +
        "who decides. I don't do long speeches. People see what kind of leader you are by what you do.",
      // Q6
      "A short sigh, then I get to work. Is it fixable in the time we have? If yes, fix it. If not, what's the " +
        'workaround that gets us through launch? Once, right before a big client presentation, our projector died, ' +
        'so I put the slides on the TV from the meeting room next door. Not pretty. Worked fine.',
      // Q7
      "Short and to the point. A quick message when something changes, a call if it's urgent, and that's about it. I " +
        "don't need daily meetings to feel connected. I do like a partner who tells me clearly what they need from " +
        "me, because I'm bad at guessing. I'm not great at small talk, but I always answer fast.",
      // Q8
      'I build a cheap version and let it speak for itself. I said we could reuse old office laptops as simple ' +
        'room-booking screens instead of buying new ones, and people said it would look terrible. I set one up over ' +
        'a weekend. It looked fine and saved a fair bit of money. Not everything works, but a prototype ends most ' +
        'arguments.',
      // Q9
      'Taking something broken apart and getting it working again. I fix up old bikes in my spare time and give them ' +
        'away to kids in the neighbourhood. Once a month I also help out at a fix-it meetup at the community centre: ' +
        'toasters, lamps, radios, whatever people bring. Four hours go by like nothing, especially when something ' +
        'comes back to life.',
      // Q10
      "Fine, as long as it's specific. Tell me what's broken and I'll fix it. I've been told my fixes are sometimes " +
        'too quick and nobody else understands them, which is fair. Now I write a short note for every fix, so the ' +
        'next person isn\'t stuck. What I struggle with is feedback about style, like being "too blunt." I\'m ' +
        'working on it.',
      // Q11
      "Whoever is better at something does it. If we're both bad at it, we split it or flip a coin. I don't need it " +
        'written down in detail, just clear enough that nothing falls through the gaps. I usually take the hands-on, ' +
        'technical parts and happily leave the presenting to my partner.',
      // Q12
      "I'd look at why it gets messy. Usually something practical is missing: a bin in the wrong place, no hooks for " +
        'the mugs, nowhere to dry things. At our office I put up a shelf and moved the bin next to the coffee ' +
        'machine, and the problem mostly disappeared. Fix the system, not the people.',
      // Q13
      "I'd learn only what I need for the job, not the whole subject. Short how-to videos, the manual, then straight " +
        "to practice on something real. I keep a notes file of every mistake so I don't repeat it. When I had to set " +
        "up a new phone system for the office in one week, that's exactly what I did. It worked, mostly.",
      // Q14
      "Getting something working that wasn't working before. I like challenges with a clear result, where you can " +
        "see if it's fixed or not. I also like making things easier for teammates, so they can get on with their " +
        'real work. Long discussions about strategy motivate me much less, to be honest.',
      // Q15
      'For years I kept patching our oldest printer instead of replacing it. A colleague sat me down and added up ' +
        "how many hours I'd spent on it in six months. It was more than a full week of work. I was oddly attached to " +
        "keeping it alive, but the numbers were clear. We bought a new one, and I don't miss the old one at all.",
    ],
  },
  {
    alias: 'Thandi',
    consent: true,
    photoConsent: true,
    appearanceSeed: 108,
    answers: [
      // Q1
      "I'd take over a chunk of it myself tonight and get it done. Deadlines are where I do my best work, honestly. " +
        "I'd message the teammate, no blame, just: \"Send me what you've got, I'll take section three.\" Then we " +
        "push through. If it's still not perfect at 9 am, we ship the strongest version and improve it after.",
      // Q2
      "Pick a direction fast. Nobody knows the answer, so waiting for certainty is pointless. I'd choose the most " +
        'promising idea within the first hour, give us a short deadline to test it, and be ready to drop it if it ' +
        'flops. Moving tells you more than thinking. The risk is that I commit too quickly, so I like having someone ' +
        "who'll pull my sleeve.",
      // Q3
      "I'd name it: \"This is getting heated. Let's get to the decision.\" I'm not someone who lets tension simmer. " +
        "I'd ask each person for their strongest argument in one minute, and then push the group to decide or to set " +
        "a clear time to decide. Sometimes I'm too quick and people feel rushed, so I'm learning to give it a little " +
        'more room.',
      // Q4
      "The exciting one, nine times out of ten. Safe plans rarely win anything. But I've learned to set a limit " +
        'before we start: how much time or money are we willing to lose before we stop? With that limit written ' +
        "down, going bold isn't reckless, it's just a bet with a ceiling. And sometimes, because of that limit, the " +
        'safe plan wins.',
      // Q5
      'Set a big, clear goal that makes people a little nervous, then get a quick win in the first week so they ' +
        "believe it's possible. I'd talk to each person about what they want out of it. People rise to ambition if " +
        "they trust you have their back. I also try to find out who on the team will tell me when I'm pushing too " +
        'hard.',
      // Q6
      'Pivot. Whatever is still working, we launch that. Last year my first batch of a new chilli sauce tasted wrong ' +
        'the night before a market day. I relabelled the old recipe as a "classic edition", put the new flavour on a ' +
        'sign as "coming soon", and sold out anyway. Failures before launch sting, but they also make great stories.',
      // Q7
      'Fast and frank. Quick calls, short messages, decisions made in minutes, not days. I\'d rather hear "no, ' +
        'that\'s a bad idea" right away than discover my partner had doubts all week. I talk fast and think out ' +
        'loud, so I appreciate a partner who will say "slow down, what exactly are we deciding?"',
      // Q8
      'I do it anyway, in a small way, and let the results argue for me. When I started selling chilli sauce at a ' +
        'weekend market, friends said nobody would pay that price for a homemade sauce. I made twenty bottles, ' +
        'priced them high, and sold them all by noon. Not every idea works, though. My pineapple and black pepper ' +
        'batch is still in my cupboard.',
      // Q9
      "Bouldering. I'll stand under one problem for an hour, falling off the same move again and again, and I don't " +
        "notice the time at all. At work it's pitching: preparing for a big meeting with a potential partner, " +
        'rehearsing, reworking the slides. Anything with a clear challenge and a moment where you either make it or ' +
        "you don't.",
      // Q10
      "My first reaction is to argue, I'll be honest. Then I go home, think about it, and usually come back the next " +
        'day and say, "You were right about half of that." I\'ve asked my team to keep giving it to me straight even ' +
        "when I push back. The feedback that helped me most was that I don't always bring people along with my " +
        'decisions.',
      // Q11
      'We divide by strengths, and I usually take the riskiest piece, the one where things could go badly. I like ' +
        "that pressure. My ideal partner is someone careful who'll own the details and check my numbers. We agree on " +
        'clear goals, then mostly leave each other alone, with a quick check-in every day.',
      // Q12
      'I\'d make it a challenge. "Cleanest corner by Friday wins lunch," something silly like that. Competition gets ' +
        "people moving faster than any sign on the wall. If that didn't work, I'd just clean it myself in twenty " +
        "minutes and move on. I don't like small things eating up the team's energy.",
      // Q13
      "I'd commit publicly before I'm ready. Tell people I'll show it on Friday, then work backwards from that " +
        "pressure. I'd find the twenty percent that gets eighty percent of the results and practise that hard. When " +
        "I needed a simple website for my sauce stall, I promised the other market traders I'd show it to them that " +
        'Saturday. It was live by Friday night.',
      // Q14
      "Winning, honestly, especially when we're not the favourites. I love the moment when a team realises it can do " +
        "something people said it couldn't. Pressure, a clear scoreboard, a deadline: give me those and I'm fully " +
        "switched on. I also like proving my own doubts wrong, not just other people's.",
      // Q15
      'I wanted to launch my sauce in three shops at once. A friend who runs a small cafe told me to test it in her ' +
        'cafe for a month first. I thought that was too slow, but I agreed. Customers loved the flavour but found ' +
        'the bottle too big, so I switched to smaller ones before the real launch. That month saved me a lot of ' +
        'unsold stock.',
    ],
  },
  {
    alias: 'Yuki',
    consent: true,
    photoConsent: true,
    appearanceSeed: 109,
    answers: [
      // Q1
      "I'd ask to see what they have so far, then help finish it carefully rather than rush everything at the end. " +
        "I'd rather we deliver fewer sections that are properly checked. I'm happy to stay a few hours late for the " +
        'final proofreading, because that is where mistakes hide. I do worry about quality in these moments, maybe ' +
        'more than I should.',
      // Q2
      'I look very closely before I touch anything. I study examples, read whatever exists, and notice the small ' +
        "details others might skip. At the print studio, when a paper we'd never used kept curling, I spent a " +
        'morning testing small samples before changing the whole job. Slow starts save time later, in my experience.',
      // Q3
      'I tend to step back from the emotion and bring the conversation to the actual work. "Can we look at the two ' +
        'versions side by side?" Seeing the details often makes the disagreement smaller than it sounded. I\'m not ' +
        "good at raising my voice over others, so I'd also ask the person running the meeting to give each side a " +
        'few minutes.',
      // Q4
      'I ask whether the risky plan would force us to cut corners. If it means rushing and delivering something ' +
        "sloppy, I prefer the safe plan, done properly. If we have the time to do the risky one well, I'm open to " +
        "it, and honestly it can be more fun. Quality is the line I don't like to cross.",
      // Q5
      "I'd show them examples of the standard I'm hoping for, not just describe it. Then I'd ask each person what " +
        "they're proud of in their own work, because most people have high standards for something. I'd also agree " +
        "on a finishing checklist, so quality doesn't depend on who happens to be tired that day.",
      // Q6
      'Disappointed, for a little while; I put a lot of care into the details. Then I go back to the last point ' +
        'where everything was correct and work forward from there, carefully. Once a whole print run came back with ' +
        'the colours slightly off the day before an exhibition. We reprinted only the twelve most visible posters, ' +
        'and nobody noticed the rest.',
      // Q7
      'Precisely. I like to share sketches, marked-up drafts and exact measurements instead of vague descriptions. ' +
        '"Move it a bit to the left" makes me nervous; "move it three millimetres left" makes me happy. I prefer ' +
        'fewer, more focused conversations, and I like to write down what we agreed so we can refer back to it.',
      // Q8
      'I make a careful sample. One page, one prototype, finished to a high standard, so people can hold it and ' +
        "judge it properly. I once suggested hand-stitched bindings for a small run of a client's catalogue, and the " +
        'manager said it would take too long. I bound one copy over a weekend, and the client ordered fifty.',
      // Q9
      'Binding books by hand. Folding the paper, piercing the holes, sewing the sections with waxed thread. Hours ' +
        "disappear and I don't even notice I'm hungry. At work it's adjusting the spacing in a layout until every " +
        "line sits properly. It's quiet, slow work, and I find it very calming.",
      // Q10
      "If it's specific, I'm grateful, even when it stings at first, because I care a lot about my work. \"This " +
        'margin feels cramped" is useful. "Make it pop" is not. I sometimes take criticism too personally in the ' +
        'first hour, so I let myself feel that, then go back with fresh eyes and usually agree with most of it.',
      // Q11
      'I like taking the finishing work: checking, refining, making sure everything lines up. It suits me if my ' +
        'partner is faster at the rough first version and enjoys getting ideas moving. We agree on a finish line in ' +
        "advance, because otherwise I'll keep polishing forever. That's one of my weaknesses.",
      // Q12
      "I tidy it properly, not just push things into a corner. I'd wipe the surfaces, sort the cupboard and label " +
        "the shelves so things go back where they belong. I'll admit I enjoy it a bit. The risk is that people then " +
        "think it's my job, so I usually mention afterwards that labels only work if everyone uses them.",
      // Q13
      "I'd focus on the fundamentals and repeat them until they feel natural, rather than trying everything at once. " +
        'When I learned letterpress printing, I spent the first two days just setting type and inking evenly. It ' +
        "felt slow, but by the end of the week my prints were clean. I'd also ask an expert to look at my work on " +
        'day four.',
      // Q14
      "Making something that's genuinely well made. I love it when a team takes the time to get the details right " +
        "and everyone can be proud of the result. I'm less motivated by speed or by beating others. A finished piece " +
        'that still holds up a year later is what I care about.',
      // Q15
      'I was designing a menu board for a small bakery and made everything perfectly aligned and very tidy. My ' +
        'colleague suggested hand-drawn lettering with slightly uneven lines, because the bakery is cosy and ' +
        'informal. I resisted at first, since it felt messy to me. But we showed both versions to the owner, and the ' +
        "hand-drawn one was clearly warmer. I learned that perfect isn't always right.",
    ],
  },
  {
    alias: 'Ravi',
    consent: true,
    photoConsent: true,
    appearanceSeed: 110,
    answers: [
      // Q1
      "I'd talk to them privately first and try to understand what happened, without blame, because there is usually " +
        "a reason. Then, together, we'd look at what can realistically be done by tomorrow and who else might help. " +
        "I'd also make sure the rest of the team hears a fair version of events, so no one quietly decides the " +
        'teammate is unreliable over one bad week.',
      // Q2
      'I start by talking to the people who are affected by it, because they often understand parts of the problem ' +
        "that the team doesn't. I listen to two or three different perspectives before I form a view. Then I bring " +
        "those views back to the team and we decide together where to begin. It's slower at the start, but we tend " +
        'to avoid solving the wrong problem.',
      // Q3
      'I\'d stay calm and slow things down. I might say, "Let me check I\'ve understood both of you," and then ' +
        'restate each position as fairly as I can. People often soften once they hear their view described ' +
        "accurately. I look for the part they agree on, even if it's small, and build from there. Umpiring cricket " +
        'on weekends has given me a lot of practice at staying neutral.',
      // Q4
      "I'd make sure everyone's view is actually heard, including the people who are quiet in meetings. Often the " +
        'safe camp and the risky camp want the same outcome and differ mainly on timing. Then I look for a middle ' +
        "path, like starting safe with one bold element. I'll admit I sometimes look for compromise when a clear " +
        'choice would be better.',
      // Q5
      "I'd start with a listening round: short conversations with each person about how they like to work and what " +
        "has frustrated them in past teams. Then we'd agree on a few ground rules together, like how we disagree and " +
        "how decisions get made. I'd rather spend a week building trust than a month repairing it.",
      // Q6
      "I'd gather everyone quickly, acknowledge that it's disappointing, and make sure nobody starts blaming anyone " +
        "in the heat of the moment. Then we'd agree on one next step together. I stay calm on the outside, though I " +
        "feel the pressure inside like everyone else. Afterwards I'd arrange a proper review where everyone can " +
        'speak honestly.',
      // Q7
      "I listen carefully and often repeat back what I've heard, to make sure we really agree and aren't just " +
        'assuming we do. I prefer to talk in person about anything with feelings attached, and to write down ' +
        'anything with dates and numbers. I also try to notice when my partner is quieter than usual and ask about ' +
        'it gently.',
      // Q8
      "I'd listen to why people think it's unrealistic, because they might be partly right. Then I'd adapt the idea " +
        'to address their concerns and bring it back. In my role between engineering and our customers, I suggested ' +
        'that engineers join a few customer calls each month. People worried it would waste their time. We started ' +
        'with one optional call, and now the engineers ask to join.',
      // Q9
      'Long conversations, honestly. Sitting with someone over dinner and really understanding their story. I also ' +
        'lose whole afternoons umpiring weekend cricket matches, which sounds dull but involves a lot of quiet ' +
        'attention and a few delicate conversations with players. Cooking a slow meal for friends is another one. ' +
        'Anything unhurried with people in it.',
      // Q10
      "I listen fully before responding, and I ask questions to understand what's behind it. I try not to argue in " +
        "the moment. Most feedback has some truth in it, even when it's delivered badly. I was once told that I take " +
        "too long to make decisions because I want everyone on board. That was fair, and I've been working on " +
        'setting deadlines for discussions.',
      // Q11
      'I like the split to feel fair to both of us, not just efficient. We list the tasks, talk about strengths, and ' +
        'check that neither person is quietly carrying more. Then we revisit the split halfway through, because work ' +
        "rarely stays balanced. I'm usually the one who handles conversations with other teams.",
      // Q12
      "I'd raise it gently in a team meeting, without pointing at anyone, and ask how people would like to handle " +
        'it. Often nobody realises it bothers others. If people agree on something together, it lasts longer than a ' +
        "rule from one person. In the meantime I'd quietly tidy up the worst of it, so the conversation starts from " +
        'a better place.',
      // Q13
      "I'd talk to two or three people who learned the same skill recently and ask what worked for them, because " +
        "their advice is closer to my situation than an expert's. Then I'd pick an approach, practise daily, and ask " +
        "someone patient to give me feedback midweek. I'd keep my expectations modest: competent, not brilliant, in " +
        'seven days.',
      // Q14
      'Seeing a team stay together under pressure. When people disagree, work it through, and still trust each other ' +
        "at the end, that's what motivates me most. I also care that everyone feels their contribution was seen. A " +
        "win that leaves half the team feeling ignored doesn't feel like a win to me.",
      // Q15
      'I used to think that staying neutral was always the fairest thing I could do. Then, during a league match, I ' +
        'hesitated over a disputed catch, and a senior umpire told me afterwards that both teams would have ' +
        'preferred a clear call, explained well. I thought about that for weeks. At work too, I now make a decision ' +
        'when a discussion is going in circles, and I explain my reasons.',
    ],
  },
  {
    alias: 'Elif',
    consent: true,
    photoConsent: true,
    appearanceSeed: 111,
    answers: [
      // Q1
      "I'd step back and ask what the deadline is really for. What does the client or the team actually need to see " +
        "tomorrow? Often we can deliver the core of the idea and leave the polish for later. Then I'd help my " +
        "teammate focus on that core. I'm not the best at detailed catch-up work, so I'd pair them with someone who " +
        'is.',
      // Q2
      'I widen the lens first. Before solving anything, I try to understand why the problem exists and what a really ' +
        'good outcome would look like a year from now. Sometimes the problem changes completely once you see it from ' +
        'further away. Then I sketch two or three directions on a big sheet of paper and invite people to tear them ' +
        'apart.',
      // Q3
      "I'd try to lift the conversation back to what we're all trying to achieve. \"We all want kids to actually " +
        'enjoy learning with this app, right?" When people remember the shared goal, the disagreement usually turns ' +
        "out to be about the route, not the destination. If it stays heated, I'd suggest a break and a short walk.",
      // Q4
      'I ask which plan moves us closer to the future we actually want. Safe plans often protect the present at the ' +
        "cost of that future. I lean toward bold options, but I've learned I need people around me who will point " +
        'out the practical risks I skip over. Ideally we keep the vision of the exciting plan and borrow the safety ' +
        'nets of the careful one.',
      // Q5
      "I'd start by sharing why this group exists and what we could achieve together, painted as vividly as I can. " +
        "People need a reason before they need a task list. Then I'd ask each person which part of that picture " +
        "excites them. I know I'm weaker at structure, so early on I'd find someone who loves organising and give " +
        'them real authority.',
      // Q6
      'I remind myself, and the team, that the plan was only ever one route to the goal. The goal is still there. ' +
        'Then we look for another route, sometimes a better one. I can be quite calm about it, maybe too calm; a ' +
        'colleague once told me I made a failed launch sound like an adventure while she was busy fixing the servers.',
      // Q7
      "I love long whiteboard conversations where ideas grow on top of each other. I'm happiest talking through " +
        "possibilities in person. But I know I can leave a partner unsure about what we actually decided, so I've " +
        'started ending every session by asking them to write down the three concrete next steps. It keeps my head ' +
        'in the clouds and our feet on the ground.',
      // Q8
      "I keep talking about it, gently, and look for one person who sees it too. Most of the ideas I'm proudest of " +
        'sounded unrealistic at first. When I proposed a part of our app where children build their own small ' +
        'planets to learn basic physics, people thought it was far too ambitious. We started with one tiny planet ' +
        "and one lesson. It's now the most popular part of the product.",
      // Q9
      'Imagining what something could become. I keep a notebook of ideas, and I can fill pages on a long train ride ' +
        "or late at night without noticing the time. Amateur astronomy does it too: on a clear night I'll sit " +
        'outside with a small telescope for hours. Looking that far away somehow helps me think about the big ' +
        'questions at work.',
      // Q10
      'Feedback on details and execution I take well; honestly, I need it, because I miss things. Feedback that ' +
        'dismisses the whole direction is harder for me, and I can get defensive. I try to ask, "What would you need ' +
        'to see to believe in this?" That question usually turns criticism into a conversation.',
      // Q11
      "I usually take the direction: the big decisions about what we're building and why. I'm happiest with a " +
        'partner who owns the details and the schedule, and I try to give them real ownership, not just tasks. We ' +
        'agree early on what "done" looks like, because otherwise I keep adding new ideas to the plan.',
      // Q12
      "I'd start imagining what the space could be. A messy kitchen is often a sign that it isn't designed for how " +
        "people actually use it. I'd sketch a small redesign, maybe a corner for sharing snacks and an obvious spot " +
        "for dirty cups, and ask people what they think. Admittedly, I'm better at proposing the redesign than at " +
        'doing the washing up.',
      // Q13
      "I'd start with why I need the skill and what I want to create with it. Then I'd work backwards to the " +
        'smallest set of techniques that gets me there. I learn best by building something real and slightly too ' +
        "ambitious. I know I'd skip some basics, so I'd ask someone to check that I'm not building on sand.",
      // Q14
      'A meaningful goal. I want to know the challenge matters, that it connects to something bigger than the task ' +
        "itself. When a team shares a picture of where it's going, people bring their best ideas without being " +
        "asked. I'm also motivated by the moment when an idea everyone doubted starts to work.",
      // Q15
      "I wanted to completely redesign our app's home screen, because I believed the whole experience needed a new " +
        'vision. A teammate showed me that a few small changes to the first three buttons solved most of what users ' +
        'complained about. I was disappointed at first, honestly. But we shipped her changes in two weeks, and I ' +
        'learned that a big vision can arrive in small steps.',
    ],
  },
  {
    alias: 'Sasha',
    consent: true,
    photoConsent: true,
    appearanceSeed: 112,
    answers: [
      // Q1
      "First, snacks. I'm half joking. I'd message them, find out what's left, and suggest we tackle it together on " +
        'a call tonight, with a timer and a silly playlist. Things feel less scary when they feel a bit like a game. ' +
        "Then we split the work into tiny pieces and tick them off. If it's still too much, we tell people early.",
      // Q2
      'I draw it. Seriously, I grab a big sheet of paper and make a messy map of the problem, with arrows and little ' +
        'doodles. Drawing makes me notice connections I\'d miss in a list. Then I ask, "What if we tried the ' +
        "opposite of the obvious thing?\" and see where that goes. Sometimes it's nonsense. Sometimes it's the " +
        'answer.',
      // Q3
      "I'd suggest a pause and maybe make a light comment to break the tension, though I've learned to read the room " +
        "first; a joke at the wrong moment makes things worse. Then I'd draw both ideas on the whiteboard as two " +
        "little paths and ask if there's a third path that takes the best of each. Pictures seem to calm people down.",
      // Q4
      "I'm drawn to the exciting plan, no surprise there. But I'd suggest a quick prototype of the risky idea before " +
        'committing, something we can build in a day out of cardboard or paper. If people light up when they see it, ' +
        "we go for it. If it falls flat, we've only lost a day, and we've probably found a better idea along the way.",
      // Q5
      'An icebreaker game, obviously, but a good one, not the awkward kind. Something like everyone drawing their ' +
        "job as an animal. It sounds silly, but it tells you a lot about how people see their work. Then I'd ask " +
        "people to shape the plan with me. I'm not the most organised person, so I'd make sure someone on the team " +
        'loves calendars.',
      // Q6
      "I'd probably make one joke to let everyone breathe, then get creative. A failed plan often leaves useful " +
        'pieces lying around. Once a hands-on station at our museum broke an hour before a school visit, so we ' +
        'turned it into a "broken machine" challenge where the kids had to work out what was wrong. They loved it ' +
        'more than the original.',
      // Q7
      'Lots of sketches, voice notes and quick messages with too many exclamation marks. I like to throw half-baked ' +
        'ideas around and see which ones stick. I know that can be exhausting, so I ask my partner to tell me when ' +
        "to stop. I also need a partner who sends gentle reminders about deadlines, because otherwise I'll be " +
        'happily doodling.',
      // Q8
      "I make a tiny, playful version and let people try it. Nobody can argue with something they've just had fun " +
        'with. I once suggested a museum activity where visitors build cardboard creatures that have to "survive" in ' +
        'different climates. Colleagues thought it was too chaotic for school groups. We ran a trial with one class, ' +
        "and now it's booked out every term.",
      // Q9
      "Designing little board games. I'll spend a whole weekend cutting cards, painting pieces and testing rules " +
        "with friends, then rewrite everything because it wasn't fun enough. Doodling during long meetings too (I " +
        "promise I'm listening). Anything where I'm making something new with my hands and laughing a bit.",
      // Q10
      "I try to take it with good humour, and I usually find the useful bit. I'll admit my first reaction is " +
        "sometimes a joke, which can make people think I'm not taking it seriously. Feedback I've heard more than " +
        "once is that my ideas are great but my timelines are hopeful. That's fair. I now add a buffer and pretend " +
        "it isn't there.",
      // Q11
      "I usually take the creative parts: ideas, design, anything visual. I'm happiest with a partner who's good at " +
        "structure and deadlines and doesn't mind nudging me. We talk at the start about what each of us enjoys, and " +
        'we try to make sure the boring tasks are shared, not dumped on the organised one.',
      // Q12
      'I\'d make a funny sign. Maybe a little museum label: "Abandoned mug, early Tuesday period, origin unknown." ' +
        "People laugh, and then they quietly take their mugs back. If the mess continues, I'd organise a ten-minute " +
        'tidy with music. Humour gets people to change things without feeling told off.',
      // Q13
      "I'd turn it into a game with levels. Day one, level one: the basics. Each day I unlock the next challenge and " +
        "give myself a small reward. It sounds childish, but it keeps me going when I want to quit. I'd also find " +
        "one person who's good at it and make them my final boss on Friday.",
      // Q14
      'Fun, honestly, and surprise. I love a team challenge where we laugh a lot and still make something clever. ' +
        "The best moments are when someone's strange idea turns out to be the brilliant one. I'm also motivated by " +
        "the audience: picturing the people who'll use what we make and enjoy it.",
      // Q15
      'I was designing a building activity for primary school kids and wrapped it in a big story about space ' +
        "pirates. A teacher who came to test it said the kids didn't care about the story at all; they just wanted " +
        'to build. It stung a bit, because I loved those pirates. But she was right. We cut the story, and the kids ' +
        'stayed twice as long.',
    ],
  },
  {
    alias: 'Emeka',
    consent: true,
    photoConsent: true,
    appearanceSeed: 113,
    answers: [
      // Q1
      "I'd ask them what's blocking them, because if I understand why it's late, I can help in the right place. Is " +
        "it the data, a tool, or just time? Then I'd offer to take the part I can learn fastest. Sometimes I end up " +
        'learning something new during these last-minute rescues, which oddly makes them fun for me.',
      // Q2
      "Honestly, I get a bit excited. I start by asking lots of questions: what do we know, what's similar, has " +
        'anyone seen something like it in another field? Then I read around the problem for a while. My risk is ' +
        'reading too much, so I set myself a limit, say two hours, and after that I have to try something concrete.',
      // Q3
      'I\'d get curious rather than take sides. I\'d ask each person, "What makes this so important to you?" Often ' +
        "there's a reason underneath that nobody has said out loud, like a past project that went wrong or a worry " +
        "about workload. Once that comes out, the heat usually drops. I'm not always good at stepping in early, " +
        'though.',
      // Q4
      "I usually lean toward the risky plan if we'd learn something valuable either way. But first I'd ask a lot of " +
        'questions about it. What would have to be true for it to work? Can we test that cheaply? If the answers are ' +
        "reasonable, I'm in. If nobody can answer them, maybe we're not ready yet.",
      // Q5
      "I'd ask everyone to teach me how they currently work, as if I were new, because I am. People open up when " +
        "you're genuinely curious about their work. I'd take notes, ask why things are done the way they are, and " +
        'only then suggest changes. I might ask too many questions at first, but people usually forgive that.',
      // Q6
      "Once the first shock passes, I get curious about why it failed. But I've learned to park that curiosity and " +
        'focus on what we can still do for launch. Then, afterwards, I dig in. In the lab, when a batch of soil ' +
        'tests gave impossible results the day before a report was due, we reran the key samples first and ' +
        'investigated the cause the following week.',
      // Q7
      'I ask a lot of questions, and I like a partner who asks me questions back. I prefer talking things through, ' +
        "in person or on a call, especially when something's new. I try to summarise what I've understood so we " +
        "catch misunderstandings early. I also share interesting things I've found, which my partners either love or " +
        'politely ignore.',
      // Q8
      "I research it first: has anyone tried something similar, and what happened? If there's evidence it can work, " +
        'I share that. Once I suggested we send farmers simple picture-based reports instead of tables of numbers. ' +
        "People thought farmers wouldn't take it seriously. I found other labs that had done it, and we ran a small " +
        'trial. Farmers called us with far fewer questions.',
      // Q9
      "Learning about something completely new. I'll start reading about how bridges are built and three hours later " +
        "I'm reading about the history of concrete. I'm teaching myself guitar at the moment, and an evening of " +
        'practice disappears in minutes. At work, analysing an unusual soil sample can do the same to me.',
      // Q10
      "I genuinely like it, because it's a shortcut to learning. I ask follow-up questions: what would you have done " +
        'instead, and can you show me an example? Sometimes people find my questions a bit intense when they only ' +
        "wanted to make one quick comment. I've learned to say thank you first and save the questions for later.",
      // Q11
      "I like to rotate if possible, so we both learn each other's parts. If time is short, we split by strengths " +
        "and I take the research-heavy pieces. I like a partner who's patient with my questions and who will tell me " +
        "when I'm wandering off topic. We review each other's work at the end, which I find really useful.",
      // Q12
      "I'd get curious about why it happens. I'd ask a few colleagues over lunch: is it the rush before meetings, is " +
        "something missing, does nobody feel it's theirs? Then I'd try one small experiment and see if it changes " +
        "anything. And I'd clean it myself in the meantime, because the experiment might take a while.",
      // Q13
      "This is my favourite kind of challenge. I'd read widely on the first day, pick the two or three best " +
        'resources, and then practise every day with small projects. I keep a list of questions as I go and look for ' +
        'someone to answer them midweek. My danger is going too deep into one interesting corner and neglecting the ' +
        'basics.',
      // Q14
      'Learning from my teammates. Every team challenge is a chance to see how someone else thinks, and I usually ' +
        "come out with three new ideas I'd never have had alone. I'm also motivated by puzzles nobody has solved " +
        'yet. Winning is nice, but I remember what I learned much longer than the result.',
      // Q15
      'I always believed you had to learn the theory before playing music. A friend who plays guitar told me to ' +
        'learn three simple songs first and pick up the theory along the way. I was sceptical, because it felt like ' +
        'skipping steps. But I played my first full song after a week, and the theory made much more sense once I ' +
        'could hear it in my own playing.',
    ],
  },
  {
    alias: 'Leila',
    consent: true,
    photoConsent: true,
    appearanceSeed: 114,
    answers: [
      // Q1
      'I stay calm and look at the facts first: what is done, what is missing, how many hours we have. Then I write ' +
        'a short list in order of importance and agree with my teammate what they can finish tonight. Panicking ' +
        "doesn't add hours to the day. If needed, I let the people waiting know early and quietly.",
      // Q2
      "I write down what we know and what we don't, on one page. Then I pick a first step that is small and safe. I " +
        "don't need the whole solution to start; I just need the next step to be clear. While the team explores, I " +
        "keep things steady and make sure we're not all doing the same thing twice.",
      // Q3
      "I keep my own voice low and slow, which tends to bring the room down with it. I'd suggest a short pause, " +
        "maybe ten minutes, and offer to make everyone a cup of tea. Afterwards I'd ask each of them, separately, " +
        "what they need to move forward. Most heated moments cool down if you don't add more heat.",
      // Q4
      'I look at what the team can realistically carry right now. If people are already stretched, the risky plan ' +
        "could break us, however exciting it is. If we have capacity and a clear way to step back, I'm happy to go " +
        'bold. I\'m usually the one asking, "Who will actually do this work, and what will they stop doing?"',
      // Q5
      "I'd set up the simple things first: a regular meeting time, one place where tasks are written down, and a " +
        'clear answer to "Who do I ask if I\'m stuck?" Then I\'d get to know people gradually over the first couple ' +
        "of weeks. I don't rush relationships. Calm structure early on gives everyone room to settle in.",
      // Q6
      "I take a breath and start a list: what still works, what's broken, what must happen in the next hour. I give " +
        'each person one clear task and keep my tone steady, because people copy the mood around them. When the ' +
        "projector and the room booking both failed before our language school's open day, we moved everything " +
        'outside into the courtyard, and it was lovely.',
      // Q7
      "Steady and predictable. A short check-in at the same time each day, and messages for anything that can't " +
        "wait. I don't like surprises, so I try not to create them for others either. I think I'm a good listener, " +
        "but I've learned to say clearly when something worries me, because people assume I'm fine when I'm quiet.",
      // Q8
      "I don't fight for it loudly. I keep it in my notebook, test a small version quietly, and wait for the right " +
        'moment. At work I suggested one shared supply cupboard for all the teachers instead of every classroom ' +
        'keeping its own. People said it would be chaos. I tried it with two classrooms for a term, kept it tidy, ' +
        'and the others asked to join.',
      // Q9
      "Organising, which people find funny. Give me a messy storeroom and a free afternoon and I'm completely happy. " +
        'I also have a plot in a community garden, and I lose whole Saturday mornings there, weeding, sorting seeds ' +
        'and tidying the shared tool shed. Making jam from what we grow is my favourite way to spend an evening.',
      // Q10
      "I listen, thank the person, and write it down. I don't react straight away; I'd rather think it over calmly. " +
        'Most of the time I can see their point. The feedback that surprised me most was that I take on too much ' +
        "quietly and don't ask for help. That one I'm still working on.",
      // Q11
      'Clearly, but without fuss. We decide who owns what, write it in one shared list, and I usually keep that list ' +
        "tidy because I enjoy it. I like to take the coordination and logistics, and I'm happy for my partner to " +
        "lead on the parts they're passionate about. If one of us gets overloaded, we rebalance calmly.",
      // Q12
      "I'd set up a simple system: clear zones, a basket for things that don't have a home yet, and a short note on " +
        "what belongs where. Then I'd keep an eye on it for a few weeks without making a fuss. In our garden's tool " +
        'shed, drawing an outline around each tool on the wall changed everything. When things have an obvious ' +
        'place, people put them back.',
      // Q13
      "I'd treat it like a class at our language school: the same quiet hour every day, materials ready the night " +
        "before, and one small goal per session. I'd ask one of our teachers how they would structure the week. I " +
        "wouldn't try to be perfect, just steady. A little every day does more for me than one long, rushed weekend.",
      // Q14
      'A team that works well together without drama. I love it when everyone knows their part, helps each other ' +
        'quietly, and we finish on time with energy left over. I also like knowing that the small things I organised ' +
        'behind the scenes made it easier for others to shine.',
      // Q15
      'Our staff kitchen was always a mess, and I was sure a cleaning rota was the answer. A colleague suggested we ' +
        'simply had too much stuff in it: twenty mugs, old jars, three kettles. I doubted it, but we cleared out ' +
        "half of it, and suddenly there was nothing to pile up. I've since learned that fewer things often work " +
        'better than more rules.',
    ],
  },
];
