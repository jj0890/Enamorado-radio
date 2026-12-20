export interface Top10Album {
  rank: number;
  artist: string;
  title: string;
  label: string;
  releaseDate: string;
  coverArtUrl: string;
  writeUp: string;
  standoutTracks: string[];
  accentColor: string;
  spotifyUrl?: string;
  appleMusicUrl?: string;
  bandcampUrl?: string;
  tags: string[];
}

export interface Top10List {
  year: number;
  title: string;
  slug: string;
  introText: string;
  outroText: string;
  publishedAt: string;
  albums: Top10Album[];
}

export const top10Albums2025: Top10List = {
  year: 2025,
  title: "Top 10 Albums of 2025",
  slug: "top-10-albums-2025",
  publishedAt: "2025-12-15",
  introText: `2025 was a year of quiet revolutions. While the mainstream pushed louder, faster, more algorithmic, the margins held steady—crafting albums that asked us to slow down, to listen closer, to feel more deeply.

This list celebrates the records that defined our year at Enamorado Radio. From the humid ambient explorations of São Paulo to the deconstructed club sounds of Berlin, from bedroom folk to orchestral noise, these albums reminded us why we do this: because music, at its best, is a portal to somewhere else entirely.

Scroll through our picks. Take your time. Each album here changed how we hear.`,
  outroText: `Thank you for scrolling through our 2025 selections. These albums represent countless hours of collective listening, heated debates, and moments of pure discovery.

Music connects us. If any of these records move you, share them with someone. Play them loud, play them soft, but play them.

Here's to another year of finding sounds that make us feel something.

— The Enamorado Radio Team`,
  albums: [
    {
      rank: 1,
      artist: "Adrianne Lenker",
      title: "Bright Future",
      label: "4AD",
      releaseDate: "2025-03-22",
      coverArtUrl: "https://images.unsplash.com/photo-1614613535308-eb5fbd3d2c17?w=800&h=800&fit=crop",
      writeUp: `Adrianne Lenker has always been a master of intimacy, but "Bright Future" achieves something transcendent. Recorded in a cabin during the quietest months of winter, these songs feel less performed than exhaled—each breath carrying the weight of hope against all evidence.

The production is spare but never empty. Her guitar work here is more confident than ever, weaving between fingerpicked delicacy and moments of startling dissonance. "Everyway" might be the most devastating love song of the decade, while "Ruined" finds her at her most sonically adventurous.

This is folk music as spiritual practice.`,
      standoutTracks: ["Everyway", "Ruined", "Fool"],
      accentColor: "#5B8C5A",
      spotifyUrl: "https://open.spotify.com",
      bandcampUrl: "https://bandcamp.com",
      tags: ["folk", "indie", "acoustic"]
    },
    {
      rank: 2,
      artist: "Floating Points",
      title: "Cascade",
      label: "Ninja Tune",
      releaseDate: "2025-02-14",
      coverArtUrl: "https://images.unsplash.com/photo-1557672172-298e090bd0f1?w=800&h=800&fit=crop",
      writeUp: `After the patient grandeur of "Promises," Sam Shepherd returns with something more immediate but no less profound. "Cascade" pulses with a nervous energy that feels almost biological—synthesizers that breathe, drums that stutter like a racing heart.

The album's centerpiece, a 12-minute journey through electronic states called "Threshold," represents some of the most thrilling production work of the year. Shepherd layers and strips away textures with surgical precision, building to catharsis without ever feeling manipulative.

Essential listening for anyone who believes electronic music can still surprise.`,
      standoutTracks: ["Threshold", "Birth/Rebirth", "Glass"],
      accentColor: "#667EEA",
      spotifyUrl: "https://open.spotify.com",
      appleMusicUrl: "https://music.apple.com",
      tags: ["electronic", "ambient", "experimental"]
    },
    {
      rank: 3,
      artist: "Arooj Aftab",
      title: "Memory Palace",
      label: "Verve Records",
      releaseDate: "2025-06-07",
      coverArtUrl: "https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=800&h=800&fit=crop",
      writeUp: `Arooj Aftab continues to defy categorization in the most beautiful way possible. "Memory Palace" draws from Sufi traditions, minimalist composition, and jazz improvisation, creating something that feels genuinely new while honoring centuries of musical tradition.

Her voice—that impossibly warm, patient instrument—carries these songs with effortless grace. The arrangements are spacious enough to get lost in, yet every note feels intentional. "Qalandar" pairs her with a 20-piece string section to devastating effect.

An album that rewards repeated listens, revealing new depths each time.`,
      standoutTracks: ["Qalandar", "Whisper Song", "Last Light"],
      accentColor: "#9C4668",
      spotifyUrl: "https://open.spotify.com",
      tags: ["jazz", "world", "minimalist"]
    },
    {
      rank: 4,
      artist: "JPEGMAFIA & Danny Brown",
      title: "Scaring the Hoes 2",
      label: "AWAL",
      releaseDate: "2025-04-20",
      coverArtUrl: "https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?w=800&h=800&fit=crop",
      writeUp: `The most unhinged collaboration in hip-hop delivers again. If the first "Scaring the Hoes" felt like controlled chaos, the sequel sounds like the chaos won. Peggy's production is more abrasive than ever—glitching, crackling, occasionally collapsing into pure noise—while Danny's verses careen between absurdist humor and unsettling intimacy.

"Garbage Man Remix" samples an actual garbage truck for three minutes straight. "Stepbrothers" features both MCs rapping over what sounds like a dial-up modem having a panic attack. Somehow, it all works brilliantly.

This is hip-hop that doesn't care if you like it. That's exactly why you will.`,
      standoutTracks: ["Garbage Man Remix", "Stepbrothers", "Digital Fentanyl"],
      accentColor: "#E53935",
      spotifyUrl: "https://open.spotify.com",
      tags: ["hip-hop", "experimental", "noise"]
    },
    {
      rank: 5,
      artist: "Lucrecia Dalt",
      title: "Atemporal",
      label: "RVNG Intl.",
      releaseDate: "2025-09-12",
      coverArtUrl: "https://images.unsplash.com/photo-1518837695005-2083093ee35b?w=800&h=800&fit=crop",
      writeUp: `Colombian artist Lucrecia Dalt has spent years building sonic worlds that feel both futuristic and ancient. "Atemporal" is her most ambitious construction yet—a concept album about time, memory, and the fluid nature of identity that sounds like nothing else released this year.

Her processed voice floats through dense electronic landscapes, occasionally recognizable as human, often transformed into something stranger. The production draws from Latin American rhythms, electroacoustic experimentation, and speculative fiction soundtracks in equal measure.

Challenging, rewarding, and utterly singular.`,
      standoutTracks: ["Atemporal I", "Serpiente", "Dissolve"],
      accentColor: "#00897B",
      spotifyUrl: "https://open.spotify.com",
      bandcampUrl: "https://bandcamp.com",
      tags: ["electronic", "experimental", "avant-garde"]
    },
    {
      rank: 6,
      artist: "Yves Tumor",
      title: "Paranoiac",
      label: "Warp Records",
      releaseDate: "2025-05-03",
      coverArtUrl: "https://images.unsplash.com/photo-1516450360452-9312f5e86fc7?w=800&h=800&fit=crop",
      writeUp: `Yves Tumor's genre-melting approach reaches its logical extreme on "Paranoiac." This is an album of collisions: glam rock meets industrial, shoegaze bleeds into noise punk, Prince shadows loom over experimental textures that feel genuinely dangerous.

The songwriting here is sharper than ever. "Operator" could've been a radio hit in 1987 or 2025—or neither. "Limerence" builds from whispered vocals to a screaming, guitar-shredding climax that left us breathless.

Rock music is often declared dead. This album is proof of resurrection.`,
      standoutTracks: ["Operator", "Limerence", "Glamour Violence"],
      accentColor: "#7B1FA2",
      spotifyUrl: "https://open.spotify.com",
      tags: ["rock", "experimental", "glam"]
    },
    {
      rank: 7,
      artist: "Mica Levi",
      title: "Slow Life",
      label: "Shelter Press",
      releaseDate: "2025-07-18",
      coverArtUrl: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=800&h=800&fit=crop",
      writeUp: `The composer behind "Under the Skin" and "Jackie" offers her most personal work yet. "Slow Life" trades orchestral grandeur for small, patient gestures—synth tones that drift like clouds, strings that barely whisper, silence that feels as composed as any note.

This is meditation music for restless minds. Each track unfolds at its own pace, refusing to be hurried. "Water Signs" stretches a single chord progression across eight minutes, somehow becoming more urgent as it slows down further.

Beautiful in the truest sense: beauty that requires attention.`,
      standoutTracks: ["Water Signs", "Drift", "Ending Credits"],
      accentColor: "#546E7A",
      spotifyUrl: "https://open.spotify.com",
      tags: ["ambient", "classical", "experimental"]
    },
    {
      rank: 8,
      artist: "McKinley Dixon",
      title: "Beloved! Paradise! Jazz!?",
      label: "City Slang",
      releaseDate: "2025-08-29",
      coverArtUrl: "https://images.unsplash.com/photo-1511379938547-c1f69419868d?w=800&h=800&fit=crop",
      writeUp: `McKinley Dixon's second full-length cements his place as one of the most exciting voices in contemporary hip-hop. "Beloved! Paradise! Jazz!?" lives up to its exuberant title—a celebration of Black art, love, and survival set against jazz arrangements that never sit still.

His flow is conversational yet precise, moving from spoken word cadences to rapid-fire delivery without losing the thread. The production, anchored by live instrumentation, feels warm and immediate. "Sun Ra's Paperwork" is a six-minute odyssey that ends with a full gospel choir.

Joyful, political, personal, and free.`,
      standoutTracks: ["Sun Ra's Paperwork", "Beloved!", "Make a Poet Black"],
      accentColor: "#FF8F00",
      spotifyUrl: "https://open.spotify.com",
      bandcampUrl: "https://bandcamp.com",
      tags: ["hip-hop", "jazz", "spoken word"]
    },
    {
      rank: 9,
      artist: "claire rousay",
      title: "Sentiment",
      label: "Thrill Jockey",
      releaseDate: "2025-10-04",
      coverArtUrl: "https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=800&h=800&fit=crop",
      writeUp: `Texas sound artist claire rousay continues to blur the lines between ambient music, field recording, and confessional songwriting. "Sentiment" layers voice memos, text-to-speech readings, and fragments of pop songs over swelling synth pads, creating something deeply moving in its vulnerability.

There's a rawness here that can be uncomfortable—rousay leaves in the awkward pauses, the voice cracks, the mundane moments. But that's precisely the point. This is music about living through the spaces between significant events.

For fans of Grouper, Fennesz, and sitting alone with your thoughts.`,
      standoutTracks: ["i don't know what to say", "here, again", "for jamie"],
      accentColor: "#8D6E63",
      spotifyUrl: "https://open.spotify.com",
      bandcampUrl: "https://bandcamp.com",
      tags: ["ambient", "experimental", "sound art"]
    },
    {
      rank: 10,
      artist: "Tirzah",
      title: "Trip9love...???",
      label: "Domino",
      releaseDate: "2025-11-21",
      coverArtUrl: "https://images.unsplash.com/photo-1459749411175-04bf5292ceea?w=800&h=800&fit=crop",
      writeUp: `Tirzah and longtime collaborator Mica Levi close out the year with an album that sounds like heartbreak rendered in code. "Trip9love...???" continues their deconstructed approach—songs that feel half-remembered, beats that stutter and skip, vocals that emerge from static like signals from another dimension.

Opener "Trip" sets the tone: a love song that sounds like it's being transmitted through a dying phone. "9love" pulses with buried R&B impulses. The closer, "???", dissolves into pure abstraction—appropriate for an album about the dissolution of certainty.

Haunting and essential.`,
      standoutTracks: ["Trip", "9love", "???"],
      accentColor: "#3949AB",
      spotifyUrl: "https://open.spotify.com",
      appleMusicUrl: "https://music.apple.com",
      tags: ["electronic", "R&B", "experimental"]
    }
  ]
};
