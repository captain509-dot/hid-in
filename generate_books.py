import urllib.request
import json
import re

url = 'https://raw.githubusercontent.com/thiagobodruk/bible/master/json/en_kjv.json'
print("Fetching KJV Bible JSON...")
req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
with urllib.request.urlopen(req) as r:
    bible = json.loads(r.read().decode('utf-8'))

# Books to include
# 1st John, 2nd John, 3rd John, Galatians, Ephesians, Philippians, Titus, Philemon, Colossians, 1 & 2 Thess, 1 & 2 Tim
TARGETS = {
    '1 John': {'id': '1john', 'short': '1st John', 'cat': 'General Epistles', 'icon': 'BookOpen', 'desc': 'Light, Fellowship, God\'s Love, and Full Assurance of Salvation.'},
    '2 John': {'id': '2john', 'short': '2nd John', 'cat': 'General Epistles', 'icon': 'Scroll', 'desc': 'Walking in Truth and Love, Guarding against Deceivers.'},
    '3 John': {'id': '3john', 'short': '3rd John', 'cat': 'General Epistles', 'icon': 'Scroll', 'desc': 'Hospitality to Fellow Laborers and Faithful Witness.'},
    'Galatians': {'id': 'galatians', 'short': 'Galatians', 'cat': 'Pauline Epistles', 'icon': 'Shield', 'desc': 'Liberty in Christ, Justification by Faith, and Walking in the Spirit.'},
    'Ephesians': {'id': 'ephesians', 'short': 'Ephesians', 'cat': 'Pauline Epistles', 'icon': 'Flame', 'desc': 'Our Wealth in Christ, Unity in the Church, and the Whole Armour of God.'},
    'Philippians': {'id': 'philippians', 'short': 'Philippians', 'cat': 'Pauline Epistles', 'icon': 'Heart', 'desc': 'Rejoicing in the Lord, the Mind of Christ, and Strength through Christ.'},
    'Colossians': {'id': 'colossians', 'short': 'Colossians', 'cat': 'Pauline Epistles', 'icon': 'Crown', 'desc': 'The Preeminence and Deity of Christ, Risen with Christ.'},
    '1 Thessalonians': {'id': '1thess', 'short': '1 Thess.', 'cat': 'Pauline Epistles', 'icon': 'Sparkles', 'desc': 'Faith, Love, Hope, the Rapture of the Church, and the Day of the Lord.'},
    '2 Thessalonians': {'id': '2thess', 'short': '2 Thess.', 'cat': 'Pauline Epistles', 'icon': 'Sparkles', 'desc': 'Comfort in Persecution, the Man of Sin, and Standing Fast in the Truth.'},
    '1 Timothy': {'id': '1tim', 'short': '1 Timothy', 'cat': 'Pauline Epistles', 'icon': 'Sword', 'desc': 'Sound Doctrine, Church Leadership, the Mystery of Godliness, Fighting the Good Fight.'},
    '2 Timothy': {'id': '2tim', 'short': '2 Timothy', 'cat': 'Pauline Epistles', 'icon': 'Sword', 'desc': 'Enduring Hardness as a Good Soldier, All Scripture Given by Inspiration of God.'},
    'Titus': {'id': 'titus', 'short': 'Titus', 'cat': 'Pauline Epistles', 'icon': 'Feather', 'desc': 'Sound Doctrine, Good Works, and Salvation by God\'s Free Grace and Mercy.'},
    'Philemon': {'id': 'philemon', 'short': 'Philemon', 'cat': 'Pauline Epistles', 'icon': 'Feather', 'desc': 'Brotherly Love, Forgiveness, and Christian Reconciliation.'}
}

bible_by_name = {b['name']: b for b in bible}

journeys = []
all_book_verses = []

# Grouping for combined journeys if helpful
JOURNEY_CONFIGS = [
    {
        'id': '1john',
        'title': '1st John (Complete Epistle)',
        'shortName': '1st John',
        'category': 'General Epistles',
        'description': 'Walk in the light, know that you have eternal life, and love the brethren. 5 Chapters, Verse by Verse.',
        'icon': 'BookOpen',
        'books': ['1 John']
    },
    {
        'id': '2-3john',
        'title': '2nd & 3rd John',
        'shortName': '2 & 3 John',
        'category': 'General Epistles',
        'description': 'Walking in truth, the doctrine of Christ, and faithful fellowship. Complete Epistles, Verse by Verse.',
        'icon': 'Scroll',
        'books': ['2 John', '3 John']
    },
    {
        'id': 'galatians',
        'title': 'Galatians (Complete Epistle)',
        'shortName': 'Galatians',
        'category': 'Pauline Epistles',
        'description': 'Liberty in Christ, Justification by Faith apart from the Law, and the Fruit of the Spirit. 6 Chapters, Verse by Verse.',
        'icon': 'Shield',
        'books': ['Galatians']
    },
    {
        'id': 'ephesians',
        'title': 'Ephesians (Complete Epistle)',
        'shortName': 'Ephesians',
        'category': 'Pauline Epistles',
        'description': 'Spiritual blessings in heavenly places, the Church, and the Whole Armour of God. 6 Chapters, Verse by Verse.',
        'icon': 'Flame',
        'books': ['Ephesians']
    },
    {
        'id': 'philippians',
        'title': 'Philippians (Complete Epistle)',
        'shortName': 'Philippians',
        'category': 'Pauline Epistles',
        'description': 'Rejoicing in the Lord always, the humble mind of Christ, and doing all things through Christ. 4 Chapters, Verse by Verse.',
        'icon': 'Heart',
        'books': ['Philippians']
    },
    {
        'id': 'titus-philemon',
        'title': 'Titus & Philemon',
        'shortName': 'Titus & Philemon',
        'category': 'Pauline Epistles',
        'description': 'Sound doctrine, regeneration by mercy, Christian fellowship, and brotherly reconciliation.',
        'icon': 'Feather',
        'books': ['Titus', 'Philemon']
    },
    {
        'id': 'colossians',
        'title': 'Colossians (Complete Epistle)',
        'shortName': 'Colossians',
        'category': 'Pauline Epistles',
        'description': 'The preeminence and deity of Jesus Christ, all fulness dwelling in Him, and heavenly affection. 4 Chapters, Verse by Verse.',
        'icon': 'Crown',
        'books': ['Colossians']
    },
    {
        'id': 'thessalonians',
        'title': '1 & 2 Thessalonians',
        'shortName': '1 & 2 Thess.',
        'category': 'Pauline Epistles',
        'description': 'The Blessed Hope, the Rapture, the Day of the Lord, and standing fast in holy faith. 8 Chapters, Verse by Verse.',
        'icon': 'Sparkles',
        'books': ['1 Thessalonians', '2 Thessalonians']
    },
    {
        'id': 'timothy',
        'title': '1 & 2 Timothy',
        'shortName': '1 & 2 Timothy',
        'category': 'Pauline Epistles',
        'description': 'Fight the good fight of faith, sound doctrine, godly leadership, and enduring as a good soldier. 10 Chapters, Verse by Verse.',
        'icon': 'Sword',
        'books': ['1 Timothy', '2 Timothy']
    }
]

def make_verse_id(ref):
    return re.sub(r'[^a-zA-Z0-9]+', '-', ref.lower()).strip('-')

def split_chapter_into_unit_chunks(verses, target=7):
    total = len(verses)
    if total <= 8:
        return [verses]
    num_units = round(total / target)
    if num_units < 2:
        num_units = 2
    while (total / num_units) > 8:
        num_units += 1
    units = []
    base_size = total // num_units
    remainder = total % num_units
    start = 0
    for i in range(num_units):
        size = base_size + (1 if i < remainder else 0)
        units.append(verses[start:start+size])
        start += size
    return units

for jcfg in JOURNEY_CONFIGS:
    journey_units = []
    unit_counter = 1

    for bname in jcfg['books']:
        bdata = bible_by_name[bname]
        bmeta = TARGETS[bname]
        
        for ch_idx, chapter_verses in enumerate(bdata['chapters']):
            ch_num = ch_idx + 1
            total_v = len(chapter_verses)
            
            # Format verses
            formatted_verses = []
            for v_idx, text in enumerate(chapter_verses):
                v_num = v_idx + 1
                ref = f"{bname} {ch_num}:{v_num}"
                vid = make_verse_id(ref)
                v_obj = {
                    'id': vid,
                    'reference': ref,
                    'text': text.strip(),
                    'topic': f"{bname} Chapter {ch_num}",
                    'chapter': ch_num,
                    'verseNumber': v_num,
                    'book': bname
                }
                formatted_verses.append(v_obj)
                all_book_verses.append(v_obj)

            # Split chapter into units of 6-8 verses
            unit_chunks = split_chapter_into_unit_chunks(formatted_verses)
            num_chunks = len(unit_chunks)

            for chunk_idx, chunk in enumerate(unit_chunks):
                v_start = chunk[0]['verseNumber']
                v_end = chunk[-1]['verseNumber']
                v_range = f"vv. {v_start}-{v_end}" if v_start != v_end else f"v. {v_start}"
                
                if num_chunks == 1:
                    unit_id = f"{bmeta['id']}-ch{ch_num}"
                    title = f"{bname} Chapter {ch_num}"
                    badge = f"{bname} {ch_num}:{v_start}-{v_end}"
                    desc = f"{bname} Chapter {ch_num} ({len(chunk)} verses). Verse by verse memorization & biblical order."
                else:
                    part_num = chunk_idx + 1
                    unit_id = f"{bmeta['id']}-ch{ch_num}-p{part_num}"
                    title = f"{bname} {ch_num}:{v_start}-{v_end}"
                    badge = f"{bname} {ch_num}:{v_start}-{v_end}"
                    desc = f"{bname} Chapter {ch_num} Part {part_num} ({v_range}, {len(chunk)} verses). Verse by verse memorization & biblical order."

                # 8 Progressive Lessons (2 lessons per circle across 4 circles)
                # Lessons 1-4: Phrase-based ONLY (Where found, fill in blank, fill in phrase). No whole verses!
                # By Lesson 5: Full verse mastery unlocked for verses introduced earlier.
                lessons = []
                total_in_chunk = len(chunk)

                # Verses groupings for 6-8 verse units:
                p1 = chunk[0:min(2, total_in_chunk)]
                p2 = chunk[min(2, total_in_chunk):min(4, total_in_chunk)] if total_in_chunk > 2 else chunk[0:1]
                p3 = chunk[min(4, total_in_chunk):] if total_in_chunk > 4 else chunk[max(0, total_in_chunk-2):]

                l1_start = p1[0]['verseNumber']
                l1_end = p1[-1]['verseNumber']
                l1_range = f"v. {l1_start}" if l1_start == l1_end else f"vv. {l1_start}-{l1_end}"

                l2_start = p2[0]['verseNumber']
                l2_end = p2[-1]['verseNumber']
                l2_range = f"v. {l2_start}" if l2_start == l2_end else f"vv. {l2_start}-{l2_end}"

                l3_start = p3[0]['verseNumber']
                l3_end = p3[-1]['verseNumber']
                l3_range = f"v. {l3_start}" if l3_start == l3_end else f"vv. {l3_start}-{l3_end}"

                # CIRCLE 1: Opening Passages (2 lessons)
                # Lesson 1: Start with first 2 verses (Where found, fill in blank, fill in phrase)
                lessons.append({
                    'id': f"{unit_id}-l1",
                    'lessonIndex': 1,
                    'circleIndex': 1,
                    'title': f"{bname} {ch_num}:{l1_range} Intro",
                    'description': f"Start with opening two verses ({l1_range}): Where found, fill in blank, and phrase completion.",
                    'chunkMode': 'first_third',
                    'allowFullVerse': False,
                    'orderChallenge': False,
                    'verses': p1,
                    'reviewVerses': []
                })

                # Lesson 2: Continue opening 2 verses (phrase drills, NO full verses)
                lessons.append({
                    'id': f"{unit_id}-l2",
                    'lessonIndex': 2,
                    'circleIndex': 1,
                    'title': f"{bname} {ch_num}:{l1_range} Phrases",
                    'description': f"Phrase drills for {l1_range}: middle clause fill-ins and word assembly.",
                    'chunkMode': 'second_third',
                    'allowFullVerse': False,
                    'orderChallenge': False,
                    'verses': p1,
                    'reviewVerses': []
                })

                # CIRCLE 2: Passage Expansion (3 lessons: lessons 3, 4, 5)
                # Lesson 3: Start next 2 verses + continue earlier 2 verses (phrase only, NO full verses)
                lessons.append({
                    'id': f"{unit_id}-l3",
                    'lessonIndex': 3,
                    'circleIndex': 2,
                    'title': f"{bname} {ch_num}:{l2_range} Intro",
                    'description': f"Start next two verses ({l2_range}) with phrase fill-ins, continuing practice on {l1_range}.",
                    'chunkMode': 'first_third',
                    'allowFullVerse': False,
                    'orderChallenge': False,
                    'verses': p2,
                    'reviewVerses': p1
                })

                # Lesson 4: Phrase expansion across all 4 verses (STILL NO full verses!)
                lessons.append({
                    'id': f"{unit_id}-l4",
                    'lessonIndex': 4,
                    'circleIndex': 2,
                    'title': f"{bname} {ch_num}:{l1_start}-{l2_end} Expansion",
                    'description': f"Phrase expansion across {l1_range} and {l2_range} with clause completion drills.",
                    'chunkMode': 'second_third',
                    'allowFullVerse': False,
                    'orderChallenge': False,
                    'verses': p1 + p2,
                    'reviewVerses': []
                })

                # Lesson 5: Start final verses in phrases; opening verses graduate to full assembly!
                lessons.append({
                    'id': f"{unit_id}-l5",
                    'lessonIndex': 5,
                    'circleIndex': 2,
                    'title': f"{bname} {ch_num}:{l3_range} & Full {l1_range}",
                    'description': f"Start final verses ({l3_range}) in phrases. Opening verses ({l1_range}) unlock full verse mastery!",
                    'chunkMode': 'full',
                    'allowFullVerse': True,
                    'orderChallenge': True,
                    'verses': p3,
                    'reviewVerses': p1
                })

                # CIRCLE 3: Passage Completion & Synthesis (2 lessons: lessons 6, 7)
                # Lesson 6: Middle verses unlock full verse + cumulative phrase review
                lessons.append({
                    'id': f"{unit_id}-l6",
                    'lessonIndex': 6,
                    'circleIndex': 3,
                    'title': f"{bname} {ch_num} Cumulative Mastery",
                    'description': f"Full verse assembly for {l2_range} with cumulative recall across all verses.",
                    'chunkMode': 'full',
                    'allowFullVerse': True,
                    'orderChallenge': True,
                    'verses': chunk,
                    'reviewVerses': []
                })

                # Lesson 7: Complete Unit Synthesis
                lessons.append({
                    'id': f"{unit_id}-l7",
                    'lessonIndex': 7,
                    'circleIndex': 3,
                    'title': f"{bname} {ch_num}:{v_start}-{v_end} Synthesis",
                    'description': f"Complete unit synthesis: assemble full verses and recite from memory.",
                    'chunkMode': 'full',
                    'allowFullVerse': True,
                    'orderChallenge': True,
                    'verses': chunk,
                    'reviewVerses': []
                })

                # UNIT REVIEW / GATEKEEPER EXAM (Visually Separate on path, EXACTLY 1 lesson, 80% to pass)
                lessons.append({
                    'id': f"{unit_id}-review",
                    'lessonIndex': 8,
                    'circleIndex': 4,
                    'title': f"{bname} {ch_num}:{v_start}-{v_end} Unit Exam",
                    'description': f"Comprehensive gatekeeper exam testing all {len(chunk)} verses of this unit. Score at least 80% to pass and unlock the next unit!",
                    'chunkMode': 'full',
                    'isUnitReview': True,
                    'isExam': True,
                    'passingScore': 80,
                    'allowFullVerse': True,
                    'orderChallenge': True,
                    'verses': chunk, # Every single verse in this unit!
                    'reviewVerses': []
                })

                journey_units.append({
                    'id': unit_id,
                    'unitNumber': unit_counter,
                    'title': title,
                    'description': desc,
                    'badge': badge,
                    'book': bname,
                    'chapter': ch_num,
                    'part': chunk_idx + 1 if num_chunks > 1 else 1,
                    'totalParts': num_chunks,
                    'totalVerses': len(chunk),
                    'lessons': lessons
                })
                unit_counter += 1

    journeys.append({
        'id': jcfg['id'],
        'title': jcfg['title'],
        'shortName': jcfg['shortName'],
        'category': jcfg['category'],
        'description': jcfg['description'],
        'icon': jcfg['icon'],
        'totalUnits': len(journey_units),
        'units': journey_units
    })

print(f"Generated {len(journeys)} book journeys with {len(all_book_verses)} total verses.")

# Write to frontend/src/data/bookCurriculums.js
output_path = 'C:/Users/andre/bible-memory-app/frontend/src/data/bookCurriculums.js'
with open(output_path, 'w', encoding='utf-8') as f:
    f.write('// Whole Book Scripture Memory Curricula (1769 King James Version)\n')
    f.write('// Verse by verse, chapter by chapter, with sequential ordering challenges.\n\n')
    f.write('export const BOOK_JOURNEYS = ')
    json.dump(journeys, f, indent=2)
    f.write(';\n\n')
    f.write('export const ALL_BOOK_VERSES = ')
    json.dump(all_book_verses, f, indent=2)
    f.write(';\n')

print("Successfully written to", output_path)
