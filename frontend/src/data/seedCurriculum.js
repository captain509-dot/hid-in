// Comprehensive KJV Scripture Memory Curriculum
// 6 Units, 12 Lessons per Unit (72 Lessons total)
// At least 6-8 core verses per unit, progressing from 1/3 verse chunks to full verses,
// with spaced repetition reviews and a comprehensive Unit Review at Lesson 12.

export const ALL_CORE_VERSES = [
  // Unit 1: The Romans Road
  { id: "rom-3-10", reference: "Romans 3:10", text: "As it is written, There is none righteous, no, not one:", topic: "Fact of Sin" },
  { id: "rom-3-23", reference: "Romans 3:23", text: "For all have sinned, and come short of the glory of God;", topic: "Fact of Sin" },
  { id: "rom-5-12", reference: "Romans 5:12", text: "Wherefore, as by one man sin entered into the world, and death by sin; and so death passed upon all men, for that all have sinned:", topic: "Universal Curse" },
  { id: "jas-2-10", reference: "James 2:10", text: "For whosoever shall keep the whole law, and yet offend in one point, he is guilty of all.", topic: "Guilt of Sin" },
  { id: "rom-6-23", reference: "Romans 6:23", text: "For the wages of sin is death; but the gift of God is eternal life through Jesus Christ our Lord.", topic: "Penalty & Gift" },
  { id: "rom-5-8", reference: "Romans 5:8", text: "But God commendeth his love toward us, in that, while we were yet sinners, Christ died for us.", topic: "God's Love" },
  { id: "rom-10-9", reference: "Romans 10:9", text: "That if thou shalt confess with thy mouth the Lord Jesus, and shalt believe in thine heart that God hath raised him from the dead, thou shalt be saved.", topic: "Salvation by Faith" },
  { id: "rom-10-10", reference: "Romans 10:10", text: "For with the heart man believeth unto righteousness; and with the mouth confession is made unto salvation.", topic: "Heart Belief" },
  { id: "rom-10-13", reference: "Romans 10:13", text: "For whosoever shall call upon the name of the Lord shall be saved.", topic: "Whosoever Will" },

  // Unit 2: Grace vs Works
  { id: "eph-2-8", reference: "Ephesians 2:8", text: "For by grace are ye saved through faith; and that not of yourselves: it is the gift of God:", topic: "Grace by Faith" },
  { id: "eph-2-9", reference: "Ephesians 2:9", text: "Not of works, lest any man should boast.", topic: "Works Excluded" },
  { id: "tit-3-5", reference: "Titus 3:5", text: "Not by works of righteousness which we have done, but according to his mercy he saved us, by the washing of regeneration, and renewing of the Holy Ghost;", topic: "Regeneration by Mercy" },
  { id: "gal-2-16", reference: "Galatians 2:16", text: "Knowing that a man is not justified by the works of the law, but by the faith of Jesus Christ, even we have believed in Jesus Christ, that we might be justified by the faith of Christ, and not by the works of the law: for by the works of the law shall no flesh be justified.", topic: "Justified by Faith" },
  { id: "rom-4-5", reference: "Romans 4:5", text: "But to him that worketh not, but believeth on him that justifieth the ungodly, his faith is counted for righteousness.", topic: "Counted for Righteousness" },
  { id: "rom-11-6", reference: "Romans 11:6", text: "And if by grace, then is it no more of works: otherwise grace is no more grace. But if it be of works, then is it no more grace: otherwise work is no more work.", topic: "Grace vs Works" },

  // Unit 3: The Deity of Jesus Christ
  { id: "john-1-1", reference: "John 1:1", text: "In the beginning was the Word, and the Word was with God, and the Word was God.", topic: "Deity of the Word" },
  { id: "john-1-14", reference: "John 1:14", text: "And the Word was made flesh, and dwelt among us, (and we beheld his glory, the glory as of the only begotten of the Father,) full of grace and truth.", topic: "The Incarnation" },
  { id: "1tim-3-16", reference: "1 Timothy 3:16", text: "And without controversy great is the mystery of godliness: God was manifest in the flesh, justified in the Spirit, seen of angels, preached unto the Gentiles, believed on in the world, received up into glory.", topic: "God Manifest in Flesh" },
  { id: "col-2-9", reference: "Colossians 2:9", text: "For in him dwelleth all the fulness of the Godhead bodily.", topic: "Fulness of Godhead" },
  { id: "john-14-6", reference: "John 14:6", text: "Jesus saith unto him, I am the way, the truth, and the life: no man cometh unto the Father, but by me.", topic: "The Only Way" },
  { id: "acts-4-12", reference: "Acts 4:12", text: "Neither is there salvation in any other: for there is none other name under heaven given among men, whereby we must be saved.", topic: "None Other Name" },
  { id: "1tim-2-5", reference: "1 Timothy 2:5", text: "For there is one God, and one mediator between God and men, the man Christ Jesus;", topic: "One Mediator" },
  { id: "heb-1-8", reference: "Hebrews 1:8", text: "But unto the Son he saith, Thy throne, O God, is for ever and ever: a sceptre of righteousness is the sceptre of thy kingdom.", topic: "The Father Calls Son God" },

  // Unit 4: Eternal Security (Once Saved, Always Saved)
  { id: "1john-5-13", reference: "1 John 5:13", text: "These things have I written unto you that believe on the name of the Son of God; that ye may know that ye have eternal life, and that ye may believe on the name of the Son of God.", topic: "Full Assurance" },
  { id: "john-10-28", reference: "John 10:28", text: "And I give unto them eternal life; and they shall never perish, neither shall any man pluck them out of my hand.", topic: "Never Perish" },
  { id: "john-10-29", reference: "John 10:29", text: "My Father, which gave them me, is greater than all; and no man is able to pluck them out of my Father's hand.", topic: "The Father's Hand" },
  { id: "john-5-24", reference: "John 5:24", text: "Verily, verily, I say unto you, He that heareth my word, and believeth on him that sent me, hath everlasting life, and shall not come into condemnation; but is passed from death unto life.", topic: "Passed into Life" },
  { id: "john-6-37", reference: "John 6:37", text: "All that the Father giveth me shall come to me; and him that cometh to me I will in no wise cast out.", topic: "Never Cast Out" },
  { id: "rom-8-38-39", reference: "Romans 8:38-39", text: "For I am persuaded, that neither death, nor life, nor angels, nor principalities, nor powers, nor things present, nor things to come, Nor height, nor depth, nor any other creature, shall be able to separate us from the love of God, which is in Christ Jesus our Lord.", topic: "Inseparable Love" },

  // Unit 5: Judgment & Eternity
  { id: "rev-20-12", reference: "Revelation 20:12", text: "And I saw the dead, small and great, stand before God; and the books were opened: and another book was opened, which is the book of life: and the dead were judged out of those things which were written in the books, according to their works.", topic: "Books Opened" },
  { id: "rev-20-15", reference: "Revelation 20:15", text: "And whosoever was not found written in the book of life was cast into the lake of fire.", topic: "Lake of Fire" },
  { id: "heb-9-27", reference: "Hebrews 9:27", text: "And as it is appointed unto men once to die, but after this the judgment:", topic: "Appointed to Die" },
  { id: "2cor-5-10", reference: "2 Corinthians 5:10", text: "For we must all appear before the judgment seat of Christ; that every one may receive the things done in his body, according to that he hath done, whether it be good or bad.", topic: "Judgment Seat of Christ" },
  { id: "john-3-18", reference: "John 3:18", text: "He that believeth on him is not condemned: but he that believeth not is condemned already, because he hath not believed in the name of the only begotten Son of God.", topic: "Condemned Already" },
  { id: "luke-16-22-23", reference: "Luke 16:22-23", text: "The rich man also died, and was buried; And in hell he lift up his eyes, being in torments, and seeth Abraham afar off, and Lazarus in his bosom.", topic: "Reality of Hell" },

  // Unit 6: The Soulwinner's Mandate
  { id: "prov-11-30", reference: "Proverbs 11:30", text: "The fruit of the righteous is a tree of life; and he that winneth souls is wise.", topic: "Wise Winneth Souls" },
  { id: "dan-12-3", reference: "Daniel 12:3", text: "And they that be wise shall shine as the brightness of the firmament; and they that turn many to righteousness as the stars for ever and ever.", topic: "Shine as Stars" },
  { id: "matt-28-19-20", reference: "Matthew 28:19-20", text: "Go ye therefore, and teach all nations, baptizing them in the name of the Father, and of the Son, and of the Holy Ghost: Teaching them to observe all things whatsoever I have commanded you: and, lo, I am with you alway, even unto the end of the world. Amen.", topic: "Great Commission" },
  { id: "luke-19-10", reference: "Luke 19:10", text: "For the Son of man is come to seek and to save that which was lost.", topic: "Seek and Save Lost" },
  { id: "mark-16-15", reference: "Mark 16:15", text: "And he said unto them, Go ye into all the world, and preach the gospel to every creature.", topic: "Preach to Every Creature" },
  { id: "acts-1-8", reference: "Acts 1:8", text: "But ye shall receive power, after that the Holy Ghost is come upon you: and ye shall be witnesses unto me both in Jerusalem, and in all Judaea, and in Samaria, and unto the uttermost part of the earth.", topic: "Power to Witness" },
  { id: "2cor-5-20", reference: "2 Corinthians 5:20", text: "Now then we are ambassadors for Christ, as though God did beseech you by us: we pray you in Christ's stead, be ye reconciled to God.", topic: "Ambassadors for Christ" }
];

function getVerse(id) {
  return ALL_CORE_VERSES.find(v => v.id === id);
}

// Helper to build 8 progressive lessons per unit (Circles 1-3 with 2, 3, 2 lessons + 1 Gatekeeper Review)
function build8Lessons(unitNumber, unitTitle, unitVerses, reviewVersesPool = []) {
  const v = unitVerses;
  const p1 = [v[0], v[1]];
  const p2 = [v[2] || v[0], v[3] || v[1]];
  const p3 = [v[4] || v[0], v[5] || v[1]];
  const allUnit = v;

  return [
    // CIRCLE 1: Opening Passages (2 lessons)
    {
      id: `lesson-${unitNumber}-1`,
      lessonIndex: 1,
      circleIndex: 1,
      title: `${p1[0].reference} & ${p1[1].reference} Intro`,
      description: "Start with opening two verses: Where found, fill in blank, phrase completion.",
      chunkMode: "first_third",
      allowFullVerse: false,
      orderChallenge: false,
      verses: p1,
      reviewVerses: []
    },
    {
      id: `lesson-${unitNumber}-2`,
      lessonIndex: 2,
      circleIndex: 1,
      title: `${p1[0].reference} & ${p1[1].reference} Phrases`,
      description: "Middle phrase drills and clause completion (no full verses).",
      chunkMode: "second_third",
      allowFullVerse: false,
      orderChallenge: false,
      verses: p1,
      reviewVerses: []
    },

    // CIRCLE 2: Passage Expansion (3 lessons)
    {
      id: `lesson-${unitNumber}-3`,
      lessonIndex: 3,
      circleIndex: 2,
      title: `${p2[0].reference} & ${p2[1].reference} Intro`,
      description: "Introduce next passages in phrases with spaced review of opening verses.",
      chunkMode: "first_third",
      allowFullVerse: false,
      orderChallenge: false,
      verses: p2,
      reviewVerses: p1
    },
    {
      id: `lesson-${unitNumber}-4`,
      lessonIndex: 4,
      circleIndex: 2,
      title: "Cross-Passage Phrase Mastery",
      description: "Phrase expansion across foundational verses.",
      chunkMode: "second_third",
      allowFullVerse: false,
      orderChallenge: false,
      verses: [...p1, ...p2],
      reviewVerses: []
    },
    {
      id: `lesson-${unitNumber}-5`,
      lessonIndex: 5,
      circleIndex: 2,
      title: "Full Passage Assembly Debut",
      description: "Opening verses unlock full verse mastery from memory! New verses in phrases.",
      chunkMode: "full",
      allowFullVerse: true,
      orderChallenge: false, // Soulwinning verses are topical, not consecutive!
      verses: p3,
      reviewVerses: p1
    },

    // CIRCLE 3: Synthesis & Recitation (2 lessons)
    {
      id: `lesson-${unitNumber}-6`,
      lessonIndex: 6,
      circleIndex: 3,
      title: "Cumulative Scripture Assembly",
      description: "Assemble full verses and practice cumulative recall.",
      chunkMode: "full",
      allowFullVerse: true,
      orderChallenge: false,
      verses: allUnit,
      reviewVerses: []
    },
    {
      id: `lesson-${unitNumber}-7`,
      lessonIndex: 7,
      circleIndex: 3,
      title: "Doctrinal Synthesis & Recitation",
      description: "Recite scriptures and master doctrine from memory.",
      chunkMode: "full",
      allowFullVerse: true,
      orderChallenge: false,
      verses: allUnit,
      reviewVerses: []
    },

    // UNIT REVIEW GATEKEEPER EXAM (Exactly 1 lesson, 80% to pass)
    {
      id: `lesson-${unitNumber}-review`,
      lessonIndex: 8,
      circleIndex: 4,
      isUnitReview: true,
      isExam: true,
      passingScore: 80,
      title: `Unit ${unitNumber} Gatekeeper Exam`,
      description: `Comprehensive exam testing all ${allUnit.length} verses of this unit. Score at least 80% to pass!`,
      chunkMode: "full",
      allowFullVerse: true,
      orderChallenge: false,
      verses: allUnit,
      reviewVerses: []
    }
  ];
}

export const CURRICULUM = [
  {
    id: "unit-1",
    title: "Unit 1: The Romans Road to Salvation",
    description: "The classic Biblical path: man's sin, the penalty, God's love, and salvation through Christ alone.",
    badge: "Cross of Grace",
    lessons: build8Lessons(
      1,
      "The Romans Road",
      [
        getVerse("rom-3-10"),
        getVerse("rom-3-23"),
        getVerse("rom-5-8"),
        getVerse("rom-6-23"),
        getVerse("rom-10-9"),
        getVerse("rom-10-10"),
        getVerse("rom-10-13"),
        getVerse("rom-5-12")
      ]
    )
  },
  {
    id: "unit-2",
    title: "Unit 2: Grace vs Works",
    description: "Salvation is 100% by God's free grace through faith, not by baptism, human good deeds, or law-keeping.",
    badge: "Shield of Faith",
    lessons: build8Lessons(
      2,
      "Grace vs Works",
      [
        getVerse("eph-2-8"),
        getVerse("eph-2-9"),
        getVerse("tit-3-5"),
        getVerse("gal-2-16"),
        getVerse("rom-4-5"),
        getVerse("rom-11-6")
      ],
      [getVerse("rom-3-23"), getVerse("rom-6-23")]
    )
  },
  {
    id: "unit-3",
    title: "Unit 3: The Deity of Jesus Christ",
    description: "Jesus is God Almighty manifest in the flesh, the eternal Word, and our sole Mediator.",
    badge: "Crown of the King",
    lessons: build8Lessons(
      3,
      "The Deity of Jesus Christ",
      [
        getVerse("john-1-1"),
        getVerse("john-1-14"),
        getVerse("1tim-3-16"),
        getVerse("col-2-9"),
        getVerse("john-14-6"),
        getVerse("acts-4-12"),
        getVerse("1tim-2-5"),
        getVerse("heb-1-8")
      ],
      [getVerse("eph-2-8"), getVerse("rom-5-8")]
    )
  },
  {
    id: "unit-4",
    title: "Unit 4: Eternal Security (Once Saved, Always Saved)",
    description: "The believer is kept safe by God's eternal promise and can never perish or be plucked away.",
    badge: "Unbreakable Anchor",
    lessons: build8Lessons(
      4,
      "Eternal Security",
      [
        getVerse("1john-5-13"),
        getVerse("john-10-28"),
        getVerse("john-10-29"),
        getVerse("john-5-24"),
        getVerse("john-6-37"),
        getVerse("rom-8-38-39")
      ],
      [getVerse("john-14-6"), getVerse("rom-10-9")]
    )
  },
  {
    id: "unit-5",
    title: "Unit 5: Judgment & Eternity",
    description: "Physical death, the Great White Throne judgment, and the urgency to rescue the lost from hell.",
    badge: "Book of Life",
    lessons: build8Lessons(
      5,
      "Judgment & Eternity",
      [
        getVerse("rev-20-12"),
        getVerse("rev-20-15"),
        getVerse("heb-9-27"),
        getVerse("2cor-5-10"),
        getVerse("john-3-18"),
        getVerse("luke-16-22-23")
      ],
      [getVerse("john-10-28"), getVerse("eph-2-9")]
    )
  },
  {
    id: "unit-6",
    title: "Unit 6: The Soulwinner's Mandate",
    description: "Winning souls is the believer's great privilege, wisdom, and highest earthly commission.",
    badge: "Soulwinner's Star",
    lessons: build8Lessons(
      6,
      "The Soulwinner's Mandate",
      [
        getVerse("prov-11-30"),
        getVerse("dan-12-3"),
        getVerse("matt-28-19-20"),
        getVerse("luke-19-10"),
        getVerse("mark-16-15"),
        getVerse("acts-1-8"),
        getVerse("2cor-5-20")
      ],
      [getVerse("rom-10-13"), getVerse("1john-5-13")]
    )
  }
];

export const RESPONSE_QUESTIONS = [
  {
    id: "q-1",
    question: "How do you know Jesus is actually God?",
    context: "A skeptic claims Jesus was just a good moral teacher or prophet, but never claimed to be God.",
    options: [
      {
        id: "opt-1",
        reference: "John 1:1 & 1 Timothy 3:16",
        text: "John 1:1 ('...and the Word was God.') & 1 Tim 3:16 ('God was manifest in the flesh...')",
        isCorrect: true,
        explanation: "Scripture unequivocally declares that Jesus is the Word who was God from eternity, and God manifest in human flesh."
      },
      {
        id: "opt-2",
        reference: "Proverbs 11:30",
        text: "Proverbs 11:30: 'The fruit of the righteous is a tree of life; and he that winneth souls is wise.'",
        isCorrect: false,
        explanation: "Proverbs 11:30 is about soulwinning wisdom, not the deity of Christ."
      },
      {
        id: "opt-3",
        reference: "Revelation 20:12",
        text: "Revelation 20:12: 'And I saw the dead, small and great, stand before God; and the books were opened...'",
        isCorrect: false,
        explanation: "Revelation 20:12 is regarding the Great White Throne judgment."
      },
      {
        id: "opt-4",
        reference: "Hebrews 9:27",
        text: "Hebrews 9:27: 'And as it is appointed unto men once to die, but after this the judgment:'",
        isCorrect: false,
        explanation: "This speaks of mortality and divine judgment, not the deity of Christ."
      }
    ]
  },
  {
    id: "q-2",
    question: "How can I know for 100% certainty that I am going to Heaven?",
    context: "A friend says nobody can truly know until they die and God weighs their good and bad deeds.",
    options: [
      {
        id: "opt-1",
        reference: "1 John 5:13 & John 5:24",
        text: "1 John 5:13 ('...that ye may know that ye have eternal life...') & John 5:24 ('...hath everlasting life, and shall not come into condemnation; but is passed from death unto life.')",
        isCorrect: true,
        explanation: "God's Word was written so that believers can KNOW they possess everlasting life now, not merely hope or guess."
      },
      {
        id: "opt-2",
        reference: "Romans 3:23",
        text: "Romans 3:23: 'For all have sinned, and come short of the glory of God;'",
        isCorrect: false,
        explanation: "Romans 3:23 proves man's fallen state, not the assurance of salvation."
      },
      {
        id: "opt-3",
        reference: "Matthew 28:19",
        text: "Matthew 28:19: 'Go ye therefore, and teach all nations...'",
        isCorrect: false,
        explanation: "This is the Great Commission command to preach the Gospel."
      },
      {
        id: "opt-4",
        reference: "Romans 3:10",
        text: "Romans 3:10: 'As it is written, There is none righteous, no, not one:'",
        isCorrect: false,
        explanation: "This establishes that no man has righteousness on his own."
      }
    ]
  },
  {
    id: "q-3",
    question: "Can't a good person reach Heaven through good deeds and helping others?",
    context: "A neighbor asks: 'I live a moral life and help the poor. Why would God turn away good works?'",
    options: [
      {
        id: "opt-1",
        reference: "Ephesians 2:8-9 & Titus 3:5",
        text: "Ephesians 2:8-9 ('Not of works, lest any man should boast') & Titus 3:5 ('Not by works of righteousness which we have done, but according to his mercy he saved us...')",
        isCorrect: true,
        explanation: "Salvation is a free gift by grace through faith. No amount of self-righteousness can atone for sin."
      },
      {
        id: "opt-2",
        reference: "Daniel 12:3",
        text: "Daniel 12:3: 'And they that be wise shall shine as the brightness of the firmament...'",
        isCorrect: false,
        explanation: "This verse addresses future rewards for soulwinners, not justification."
      },
      {
        id: "opt-3",
        reference: "John 1:1",
        text: "John 1:1: 'In the beginning was the Word, and the Word was with God, and the Word was God.'",
        isCorrect: false,
        explanation: "This proves the deity of Christ."
      },
      {
        id: "opt-4",
        reference: "Revelation 20:15",
        text: "Revelation 20:15: 'And whosoever was not found written in the book of life was cast into the lake of fire.'",
        isCorrect: false,
        explanation: "This warns of the fate of the lost, but doesn't directly explain grace vs works."
      }
    ]
  },
  {
    id: "q-4",
    question: "What if I stumble or sin tomorrow? Can I ever lose my salvation?",
    context: "A newly saved Christian is fearful that their weaknesses might cause God to revoke eternal life.",
    options: [
      {
        id: "opt-1",
        reference: "John 10:28-29",
        text: "John 10:28-29: '...they shall never perish, neither shall any man pluck them out of my hand. My Father, which gave them me, is greater than all; and no man is able to pluck them out of my Father's hand.'",
        isCorrect: true,
        explanation: "Once saved, always saved. Eternal life is eternal, and the believer is kept secure in both Jesus' and the Father's hand."
      },
      {
        id: "opt-2",
        reference: "Romans 6:23",
        text: "Romans 6:23: 'For the wages of sin is death; but the gift of God is eternal life...'",
        isCorrect: false,
        explanation: "While this mentions the gift of eternal life, John 10:28-29 explicitly addresses the impossibility of losing it."
      },
      {
        id: "opt-3",
        reference: "Romans 10:13",
        text: "Romans 10:13: 'For whosoever shall call upon the name of the Lord shall be saved.'",
        isCorrect: false,
        explanation: "This teaches how to be saved initially."
      },
      {
        id: "opt-4",
        reference: "Hebrews 9:27",
        text: "Hebrews 9:27: 'And as it is appointed unto men once to die, but after this the judgment:'",
        isCorrect: false,
        explanation: "This addresses physical death and judgment."
      }
    ]
  },
  {
    id: "q-5",
    question: "Why do Christians claim Jesus is the only way to God?",
    context: "A colleague argues that all sincere world religions lead to the same God.",
    options: [
      {
        id: "opt-1",
        reference: "John 14:6 & Acts 4:12",
        text: "John 14:6 ('I am the way, the truth, and the life: no man cometh unto the Father, but by me.') & Acts 4:12 ('Neither is there salvation in any other: for there is none other name under heaven...')",
        isCorrect: true,
        explanation: "Jesus Christ personally declared Himself the exclusive way. No other name or prophet paid for human sin with sinless blood."
      },
      {
        id: "opt-2",
        reference: "Romans 3:10",
        text: "Romans 3:10: 'As it is written, There is none righteous, no, not one:'",
        isCorrect: false,
        explanation: "This shows human sinfulness, not Christ's exclusivity."
      },
      {
        id: "opt-3",
        reference: "Proverbs 11:30",
        text: "Proverbs 11:30: 'The fruit of the righteous is a tree of life; and he that winneth souls is wise.'",
        isCorrect: false,
        explanation: "This is a call to soulwinning."
      },
      {
        id: "opt-4",
        reference: "Ephesians 2:8",
        text: "Ephesians 2:8: 'For by grace are ye saved through faith...'",
        isCorrect: false,
        explanation: "This explains salvation by grace."
      }
    ]
  },
  {
    id: "q-6",
    question: "What must I do to be saved right now?",
    context: "An inquirer asks: 'I realize I am a sinner. What exact steps does the Bible say I must take to be saved today?'",
    options: [
      {
        id: "opt-1",
        reference: "Romans 10:9-10 & Acts 16:31",
        text: "Romans 10:9 ('That if thou shalt confess with thy mouth the Lord Jesus, and shalt believe in thine heart that God hath raised him from the dead, thou shalt be saved.') & Acts 16:31 ('Believe on the Lord Jesus Christ, and thou shalt be saved...')",
        isCorrect: true,
        explanation: "Salvation requires genuine heart belief in the resurrected Christ and calling upon His name."
      },
      {
        id: "opt-2",
        reference: "Hebrews 9:22",
        text: "Hebrews 9:22: 'And almost all things are by the law purged with blood...'",
        isCorrect: false,
        explanation: "Hebrews 9:22 explains the need for atonement, but Romans 10:9 gives the direct instruction on how to be saved."
      },
      {
        id: "opt-3",
        reference: "Daniel 12:3",
        text: "Daniel 12:3: 'And they that be wise shall shine as the brightness of the firmament...'",
        isCorrect: false,
        explanation: "This relates to soulwinners shining in eternity."
      },
      {
        id: "opt-4",
        reference: "2 Corinthians 5:10",
        text: "2 Corinthians 5:10: 'For we must all appear before the judgment seat of Christ...'",
        isCorrect: false,
        explanation: "This is the judgment seat for believer evaluation."
      }
    ]
  },
  {
    id: "q-7",
    question: "What happens to those who die without Christ?",
    context: "A skeptic asks what happens at the end of time to those who never accepted Christ.",
    options: [
      {
        id: "opt-1",
        reference: "Revelation 20:12 & 20:15",
        text: "Revelation 20:12 ('And I saw the dead, small and great, stand before God...') & 20:15 ('And whosoever was not found written in the book of life was cast into the lake of fire.')",
        isCorrect: true,
        explanation: "Those not found written in the Book of Life face the Great White Throne judgment and the lake of fire."
      },
      {
        id: "opt-2",
        reference: "Romans 10:13",
        text: "Romans 10:13: 'For whosoever shall call upon the name of the Lord shall be saved.'",
        isCorrect: false,
        explanation: "This is the promise of salvation for those who call upon the Lord."
      },
      {
        id: "opt-3",
        reference: "1 John 5:13",
        text: "1 John 5:13: 'These things have I written unto you that believe... that ye may know that ye have eternal life...'",
        isCorrect: false,
        explanation: "This is assurance for believers."
      },
      {
        id: "opt-4",
        reference: "John 1:14",
        text: "John 1:14: 'And the Word was made flesh, and dwelt among us...'",
        isCorrect: false,
        explanation: "This is the incarnation of Jesus Christ."
      }
    ]
  },
  {
    id: "q-8",
    question: "Does the Bible command Christians to personally witness to the lost?",
    context: "A believer asks whether soulwinning is only for pastors and evangelists.",
    options: [
      {
        id: "opt-1",
        reference: "Proverbs 11:30 & Matthew 28:19",
        text: "Proverbs 11:30 ('...he that winneth souls is wise.') & Matthew 28:19 ('Go ye therefore, and teach all nations, baptizing them...')",
        isCorrect: true,
        explanation: "Winning souls is God's mandate for every believer and the mark of spiritual wisdom."
      },
      {
        id: "opt-2",
        reference: "John 10:28",
        text: "John 10:28: 'And I give unto them eternal life; and they shall never perish...'",
        isCorrect: false,
        explanation: "This is eternal security, not the evangelistic mandate."
      },
      {
        id: "opt-3",
        reference: "James 2:10",
        text: "James 2:10: 'For whosoever shall keep the whole law, and yet offend in one point, he is guilty of all.'",
        isCorrect: false,
        explanation: "This proves man's guilt under the law."
      },
      {
        id: "opt-4",
        reference: "Titus 3:5",
        text: "Titus 3:5: 'Not by works of righteousness which we have done...'",
        isCorrect: false,
        explanation: "This teaches regeneration by God's mercy."
      }
    ]
  }
];

import { BOOK_JOURNEYS, ALL_BOOK_VERSES } from './bookCurriculums.js';

export const SOULWINNING_JOURNEY = {
  id: 'soulwinning',
  title: 'Soul Winning & Foundations',
  shortName: 'Soul Winning',
  category: 'Evangelism & Doctrine',
  description: 'The Romans Road, Grace vs Works, Deity of Christ, Eternal Security, Judgment & Soulwinning Mandate.',
  icon: 'Cross',
  totalUnits: 6,
  units: CURRICULUM
};

export const ALL_JOURNEYS = [
  SOULWINNING_JOURNEY,
  ...BOOK_JOURNEYS
];

export const ALL_VERSES = [
  ...ALL_CORE_VERSES,
  ...ALL_BOOK_VERSES
];
