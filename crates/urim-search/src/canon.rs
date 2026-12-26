//! Canonical Bible book catalog (66 Protestant + 19 USFM 3.0 Deuterocanonical books)
//! and O(1) first-byte-indexed book alias lookup. Zero external dependencies.

use crate::json::{push_json_escaped, push_json_str_array, push_json_usize};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BookMeta {
    pub code: &'static str,
    pub short: &'static str,
    pub name: &'static str,
    pub aliases: &'static [&'static str],
    pub testament: &'static str,
    pub section: &'static str,
    pub chapters: u16,
    pub order: usize,
}

pub const BOOKS: &[BookMeta] = &[
    BookMeta { code: "GEN", short: "Gen", name: "Genesis", aliases: &["gen", "ge", "gn", "genesis"], testament: "OT", section: "Torah", chapters: 50, order: 0 },
    BookMeta { code: "EXO", short: "Exod", name: "Exodus", aliases: &["exo", "ex", "exod", "exodus"], testament: "OT", section: "Torah", chapters: 40, order: 1 },
    BookMeta { code: "LEV", short: "Lev", name: "Leviticus", aliases: &["lev", "le", "lv", "leviticus"], testament: "OT", section: "Torah", chapters: 27, order: 2 },
    BookMeta { code: "NUM", short: "Num", name: "Numbers", aliases: &["num", "nu", "nm", "numbers"], testament: "OT", section: "Torah", chapters: 36, order: 3 },
    BookMeta { code: "DEU", short: "Deut", name: "Deuteronomy", aliases: &["deu", "dt", "deut", "deuteronomy"], testament: "OT", section: "Torah", chapters: 34, order: 4 },
    BookMeta { code: "JOS", short: "Josh", name: "Joshua", aliases: &["jos", "josh", "joshua"], testament: "OT", section: "History", chapters: 24, order: 5 },
    BookMeta { code: "JDG", short: "Judg", name: "Judges", aliases: &["jdg", "judg", "judges"], testament: "OT", section: "History", chapters: 21, order: 6 },
    BookMeta { code: "RUT", short: "Ruth", name: "Ruth", aliases: &["rut", "ru", "ruth"], testament: "OT", section: "History", chapters: 4, order: 7 },
    BookMeta { code: "1SA", short: "1 Sam", name: "1 Samuel", aliases: &["1sa", "1sam", "1 sam", "1 samuel"], testament: "OT", section: "History", chapters: 31, order: 8 },
    BookMeta { code: "2SA", short: "2 Sam", name: "2 Samuel", aliases: &["2sa", "2sam", "2 sam", "2 samuel"], testament: "OT", section: "History", chapters: 24, order: 9 },
    BookMeta { code: "1KI", short: "1 Kgs", name: "1 Kings", aliases: &["1ki", "1kgs", "1 kings"], testament: "OT", section: "History", chapters: 22, order: 10 },
    BookMeta { code: "2KI", short: "2 Kgs", name: "2 Kings", aliases: &["2ki", "2kgs", "2 kings"], testament: "OT", section: "History", chapters: 25, order: 11 },
    BookMeta { code: "1CH", short: "1 Chr", name: "1 Chronicles", aliases: &["1ch", "1chr", "1 chronicles"], testament: "OT", section: "History", chapters: 29, order: 12 },
    BookMeta { code: "2CH", short: "2 Chr", name: "2 Chronicles", aliases: &["2ch", "2chr", "2 chronicles"], testament: "OT", section: "History", chapters: 36, order: 13 },
    BookMeta { code: "EZR", short: "Ezra", name: "Ezra", aliases: &["ezr", "ezra"], testament: "OT", section: "History", chapters: 10, order: 14 },
    BookMeta { code: "NEH", short: "Neh", name: "Nehemiah", aliases: &["neh", "nehemiah"], testament: "OT", section: "History", chapters: 13, order: 15 },
    BookMeta { code: "EST", short: "Esth", name: "Esther", aliases: &["est", "esth", "esther"], testament: "OT", section: "History", chapters: 10, order: 16 },
    BookMeta { code: "JOB", short: "Job", name: "Job", aliases: &["job"], testament: "OT", section: "Wisdom", chapters: 42, order: 17 },
    BookMeta { code: "PSA", short: "Ps", name: "Psalms", aliases: &["psa", "ps", "pss", "psalm", "psalms"], testament: "OT", section: "Wisdom", chapters: 150, order: 18 },
    BookMeta { code: "PRO", short: "Prov", name: "Proverbs", aliases: &["pro", "pr", "prov", "proverbs"], testament: "OT", section: "Wisdom", chapters: 31, order: 19 },
    BookMeta { code: "ECC", short: "Eccl", name: "Ecclesiastes", aliases: &["ecc", "eccl", "ecclesiastes"], testament: "OT", section: "Wisdom", chapters: 12, order: 20 },
    BookMeta { code: "SNG", short: "Song", name: "Song of Solomon", aliases: &["sng", "song", "sos", "song of solomon"], testament: "OT", section: "Wisdom", chapters: 8, order: 21 },
    BookMeta { code: "ISA", short: "Isa", name: "Isaiah", aliases: &["isa", "is", "isaiah"], testament: "OT", section: "Prophets", chapters: 66, order: 22 },
    BookMeta { code: "JER", short: "Jer", name: "Jeremiah", aliases: &["jer", "je", "jeremiah"], testament: "OT", section: "Prophets", chapters: 52, order: 23 },
    BookMeta { code: "LAM", short: "Lam", name: "Lamentations", aliases: &["lam", "lamentations"], testament: "OT", section: "Prophets", chapters: 5, order: 24 },
    BookMeta { code: "EZK", short: "Ezek", name: "Ezekiel", aliases: &["ezk", "ezek", "ezekiel"], testament: "OT", section: "Prophets", chapters: 48, order: 25 },
    BookMeta { code: "DAN", short: "Dan", name: "Daniel", aliases: &["dan", "da", "daniel"], testament: "OT", section: "Prophets", chapters: 12, order: 26 },
    BookMeta { code: "HOS", short: "Hos", name: "Hosea", aliases: &["hos", "hosea"], testament: "OT", section: "Prophets", chapters: 14, order: 27 },
    BookMeta { code: "JOL", short: "Joel", name: "Joel", aliases: &["jol", "joel"], testament: "OT", section: "Prophets", chapters: 3, order: 28 },
    BookMeta { code: "AMO", short: "Amos", name: "Amos", aliases: &["amo", "amos"], testament: "OT", section: "Prophets", chapters: 9, order: 29 },
    BookMeta { code: "OBA", short: "Obad", name: "Obadiah", aliases: &["oba", "obad", "obadiah"], testament: "OT", section: "Prophets", chapters: 1, order: 30 },
    BookMeta { code: "JON", short: "Jonah", name: "Jonah", aliases: &["jon", "jonah"], testament: "OT", section: "Prophets", chapters: 4, order: 31 },
    BookMeta { code: "MIC", short: "Mic", name: "Micah", aliases: &["mic", "micah"], testament: "OT", section: "Prophets", chapters: 7, order: 32 },
    BookMeta { code: "NAM", short: "Nah", name: "Nahum", aliases: &["nam", "nah", "nahum"], testament: "OT", section: "Prophets", chapters: 3, order: 33 },
    BookMeta { code: "HAB", short: "Hab", name: "Habakkuk", aliases: &["hab", "habakkuk"], testament: "OT", section: "Prophets", chapters: 3, order: 34 },
    BookMeta { code: "ZEP", short: "Zeph", name: "Zephaniah", aliases: &["zep", "zeph", "zephaniah"], testament: "OT", section: "Prophets", chapters: 3, order: 35 },
    BookMeta { code: "HAG", short: "Hag", name: "Haggai", aliases: &["hag", "haggai"], testament: "OT", section: "Prophets", chapters: 2, order: 36 },
    BookMeta { code: "ZEC", short: "Zech", name: "Zechariah", aliases: &["zec", "zech", "zechariah"], testament: "OT", section: "Prophets", chapters: 14, order: 37 },
    BookMeta { code: "MAL", short: "Mal", name: "Malachi", aliases: &["mal", "malachi"], testament: "OT", section: "Prophets", chapters: 4, order: 38 },
    BookMeta { code: "MAT", short: "Matt", name: "Matthew", aliases: &["mat", "mt", "matt", "matthew"], testament: "NT", section: "Gospels", chapters: 28, order: 39 },
    BookMeta { code: "MRK", short: "Mark", name: "Mark", aliases: &["mrk", "mk", "mark"], testament: "NT", section: "Gospels", chapters: 16, order: 40 },
    BookMeta { code: "LUK", short: "Luke", name: "Luke", aliases: &["luk", "lk", "luke"], testament: "NT", section: "Gospels", chapters: 24, order: 41 },
    BookMeta { code: "JHN", short: "John", name: "John", aliases: &["jhn", "jn", "john"], testament: "NT", section: "Gospels", chapters: 21, order: 42 },
    BookMeta { code: "ACT", short: "Acts", name: "Acts", aliases: &["act", "acts"], testament: "NT", section: "Acts", chapters: 28, order: 43 },
    BookMeta { code: "ROM", short: "Rom", name: "Romans", aliases: &["rom", "ro", "rm", "romans"], testament: "NT", section: "Epistles", chapters: 16, order: 44 },
    BookMeta { code: "1CO", short: "1 Cor", name: "1 Corinthians", aliases: &["1co", "1cor", "1 cor", "1 corinthians"], testament: "NT", section: "Epistles", chapters: 16, order: 45 },
    BookMeta { code: "2CO", short: "2 Cor", name: "2 Corinthians", aliases: &["2co", "2cor", "2 cor", "2 corinthians"], testament: "NT", section: "Epistles", chapters: 13, order: 46 },
    BookMeta { code: "GAL", short: "Gal", name: "Galatians", aliases: &["gal", "ga", "galatians"], testament: "NT", section: "Epistles", chapters: 6, order: 47 },
    BookMeta { code: "EPH", short: "Eph", name: "Ephesians", aliases: &["eph", "ephesians"], testament: "NT", section: "Epistles", chapters: 6, order: 48 },
    BookMeta { code: "PHP", short: "Phil", name: "Philippians", aliases: &["php", "phil", "philippians"], testament: "NT", section: "Epistles", chapters: 4, order: 49 },
    BookMeta { code: "COL", short: "Col", name: "Colossians", aliases: &["col", "colossians"], testament: "NT", section: "Epistles", chapters: 4, order: 50 },
    BookMeta { code: "1TH", short: "1 Thess", name: "1 Thessalonians", aliases: &["1th", "1thess", "1 thessalonians"], testament: "NT", section: "Epistles", chapters: 5, order: 51 },
    BookMeta { code: "2TH", short: "2 Thess", name: "2 Thessalonians", aliases: &["2th", "2thess", "2 thessalonians"], testament: "NT", section: "Epistles", chapters: 3, order: 52 },
    BookMeta { code: "1TI", short: "1 Tim", name: "1 Timothy", aliases: &["1ti", "1tim", "1 timothy"], testament: "NT", section: "Epistles", chapters: 6, order: 53 },
    BookMeta { code: "2TI", short: "2 Tim", name: "2 Timothy", aliases: &["2ti", "2tim", "2 timothy"], testament: "NT", section: "Epistles", chapters: 4, order: 54 },
    BookMeta { code: "TIT", short: "Titus", name: "Titus", aliases: &["tit", "titus"], testament: "NT", section: "Epistles", chapters: 3, order: 55 },
    BookMeta { code: "PHM", short: "Phlm", name: "Philemon", aliases: &["phm", "phlm", "philemon"], testament: "NT", section: "Epistles", chapters: 1, order: 56 },
    BookMeta { code: "HEB", short: "Heb", name: "Hebrews", aliases: &["heb", "hebrews"], testament: "NT", section: "Epistles", chapters: 13, order: 57 },
    BookMeta { code: "JAS", short: "Jas", name: "James", aliases: &["jas", "jam", "james"], testament: "NT", section: "Epistles", chapters: 5, order: 58 },
    BookMeta { code: "1PE", short: "1 Pet", name: "1 Peter", aliases: &["1pe", "1pet", "1 pet", "1 peter"], testament: "NT", section: "Epistles", chapters: 5, order: 59 },
    BookMeta { code: "2PE", short: "2 Pet", name: "2 Peter", aliases: &["2pe", "2pet", "2 pet", "2 peter"], testament: "NT", section: "Epistles", chapters: 3, order: 60 },
    BookMeta { code: "1JN", short: "1 John", name: "1 John", aliases: &["1jn", "1john", "1 john"], testament: "NT", section: "Epistles", chapters: 5, order: 61 },
    BookMeta { code: "2JN", short: "2 John", name: "2 John", aliases: &["2jn", "2john", "2 john"], testament: "NT", section: "Epistles", chapters: 1, order: 62 },
    BookMeta { code: "3JN", short: "3 John", name: "3 John", aliases: &["3jn", "3john", "3 john"], testament: "NT", section: "Epistles", chapters: 1, order: 63 },
    BookMeta { code: "JUD", short: "Jude", name: "Jude", aliases: &["jud", "jude"], testament: "NT", section: "Epistles", chapters: 1, order: 64 },
    BookMeta { code: "REV", short: "Rev", name: "Revelation", aliases: &["rev", "re", "revelation"], testament: "NT", section: "Apocalyptic", chapters: 22, order: 65 },
    // Standard USFM 3.0 Deuterocanonical / Apocryphal books
    BookMeta { code: "TOB", short: "Tob", name: "Tobit", aliases: &["tob", "tobit"], testament: "DC", section: "Deuterocanon", chapters: 14, order: 66 },
    BookMeta { code: "JDT", short: "Jdt", name: "Judith", aliases: &["jdt", "jdth", "judith"], testament: "DC", section: "Deuterocanon", chapters: 16, order: 67 },
    BookMeta { code: "ESG", short: "Esth (Gk)", name: "Esther (Greek)", aliases: &["esg", "gkest", "greek esther", "addesth", "additions to esther"], testament: "DC", section: "Deuterocanon", chapters: 10, order: 68 },
    BookMeta { code: "WIS", short: "Wis", name: "Wisdom of Solomon", aliases: &["wis", "wisd", "wisdom", "wisdom of solomon"], testament: "DC", section: "Deuterocanon", chapters: 19, order: 69 },
    BookMeta { code: "SIR", short: "Sir", name: "Sirach", aliases: &["sir", "sirach", "ecclus", "ecclesiasticus", "ben sira"], testament: "DC", section: "Deuterocanon", chapters: 51, order: 70 },
    BookMeta { code: "BAR", short: "Bar", name: "Baruch", aliases: &["bar", "baruch"], testament: "DC", section: "Deuterocanon", chapters: 6, order: 71 },
    BookMeta { code: "LJE", short: "Ep Jer", name: "Letter of Jeremiah", aliases: &["lje", "epjer", "letter of jeremiah", "epistle of jeremiah"], testament: "DC", section: "Deuterocanon", chapters: 1, order: 72 },
    BookMeta { code: "S3Y", short: "Pr Azar", name: "Song of the Three Young Men", aliases: &["s3y", "pr azar", "prayer of azariah", "song of the three", "song of the three young men"], testament: "DC", section: "Deuterocanon", chapters: 1, order: 73 },
    BookMeta { code: "SUS", short: "Sus", name: "Susanna", aliases: &["sus", "susanna"], testament: "DC", section: "Deuterocanon", chapters: 1, order: 74 },
    BookMeta { code: "BEL", short: "Bel", name: "Bel and the Dragon", aliases: &["bel", "bel and the dragon"], testament: "DC", section: "Deuterocanon", chapters: 1, order: 75 },
    BookMeta { code: "1MA", short: "1 Macc", name: "1 Maccabees", aliases: &["1ma", "1macc", "1 macc", "1 maccabees"], testament: "DC", section: "Deuterocanon", chapters: 16, order: 76 },
    BookMeta { code: "2MA", short: "2 Macc", name: "2 Maccabees", aliases: &["2ma", "2macc", "2 macc", "2 maccabees"], testament: "DC", section: "Deuterocanon", chapters: 15, order: 77 },
    BookMeta { code: "1ES", short: "1 Esd", name: "1 Esdras", aliases: &["1es", "1esd", "1 esd", "1 esdras"], testament: "DC", section: "Deuterocanon", chapters: 9, order: 78 },
    BookMeta { code: "MAN", short: "Pr Man", name: "Prayer of Manasseh", aliases: &["man", "prman", "pr man", "prayer of manasseh"], testament: "DC", section: "Deuterocanon", chapters: 1, order: 79 },
    BookMeta { code: "PS2", short: "Ps 151", name: "Psalm 151", aliases: &["ps2", "addps", "ps 151", "psalm 151"], testament: "DC", section: "Deuterocanon", chapters: 1, order: 80 },
    BookMeta { code: "3MA", short: "3 Macc", name: "3 Maccabees", aliases: &["3ma", "3macc", "3 macc", "3 maccabees"], testament: "DC", section: "Deuterocanon", chapters: 7, order: 81 },
    BookMeta { code: "2ES", short: "2 Esd", name: "2 Esdras", aliases: &["2es", "2esd", "2 esd", "2 esdras", "4 ezra"], testament: "DC", section: "Deuterocanon", chapters: 16, order: 82 },
    BookMeta { code: "4MA", short: "4 Macc", name: "4 Maccabees", aliases: &["4ma", "4macc", "4 macc", "4 maccabees"], testament: "DC", section: "Deuterocanon", chapters: 18, order: 83 },
    BookMeta { code: "DAG", short: "Dan (Gk)", name: "Daniel (Greek)", aliases: &["dag", "gkdan", "greek daniel"], testament: "DC", section: "Deuterocanon", chapters: 14, order: 84 },
];

#[inline]
fn lookup_usfm3(b: &[u8]) -> Option<&'static BookMeta> {
    if b.len() != 3 {
        return None;
    }
    let up = [
        b[0].to_ascii_uppercase(),
        b[1].to_ascii_uppercase(),
        b[2].to_ascii_uppercase(),
    ];
    let idx = match &up {
        b"GEN" => 0, b"EXO" => 1, b"LEV" => 2, b"NUM" => 3, b"DEU" => 4,
        b"JOS" => 5, b"JDG" => 6, b"RUT" => 7, b"1SA" => 8, b"2SA" => 9,
        b"1KI" => 10, b"2KI" => 11, b"1CH" => 12, b"2CH" => 13, b"EZR" => 14,
        b"NEH" => 15, b"EST" => 16, b"JOB" => 17, b"PSA" => 18, b"PRO" => 19,
        b"ECC" => 20, b"SNG" => 21, b"ISA" => 22, b"JER" => 23, b"LAM" => 24,
        b"EZK" => 25, b"DAN" => 26, b"HOS" => 27, b"JOL" => 28, b"AMO" => 29,
        b"OBA" => 30, b"JON" => 31, b"MIC" => 32, b"NAM" => 33, b"HAB" => 34,
        b"ZEP" => 35, b"HAG" => 36, b"ZEC" => 37, b"MAL" => 38, b"MAT" => 39,
        b"MRK" => 40, b"LUK" => 41, b"JHN" => 42, b"ACT" => 43, b"ROM" => 44,
        b"1CO" => 45, b"2CO" => 46, b"GAL" => 47, b"EPH" => 48, b"PHP" => 49,
        b"COL" => 50, b"1TH" => 51, b"2TH" => 52, b"1TI" => 53, b"2TI" => 54,
        b"TIT" => 55, b"PHM" => 56, b"HEB" => 57, b"JAS" => 58, b"1PE" => 59,
        b"2PE" => 60, b"1JN" => 61, b"2JN" => 62, b"3JN" => 63, b"JUD" => 64,
        b"REV" => 65, b"TOB" => 66, b"JDT" => 67, b"ESG" => 68, b"WIS" => 69,
        b"SIR" => 70, b"BAR" => 71, b"LJE" => 72, b"S3Y" => 73, b"SUS" => 74,
        b"BEL" => 75, b"1MA" => 76, b"2MA" => 77, b"1ES" => 78, b"MAN" => 79,
        b"PS2" => 80, b"3MA" => 81, b"2ES" => 82, b"4MA" => 83, b"DAG" => 84,
        _ => return None,
    };
    Some(&BOOKS[idx])
}

#[inline]
const fn first_byte_bucket(b: u8) -> Option<usize> {
    match b {
        b'0'..=b'9' => Some((b - b'0') as usize),
        b'a'..=b'z' => Some(10 + (b - b'a') as usize),
        b'A'..=b'Z' => Some(10 + (b - b'A') as usize),
        _ => None,
    }
}

const fn build_first_byte_mask() -> [u128; 36] {
    let mut table = [0u128; 36];
    let mut i = 0;
    while i < BOOKS.len() {
        let bit = 1u128 << i;
        let b = &BOOKS[i];
        if let Some(k) = first_byte_bucket(b.code.as_bytes()[0]) {
            table[k] |= bit;
        }
        if let Some(k) = first_byte_bucket(b.name.as_bytes()[0]) {
            table[k] |= bit;
        }
        let mut j = 0;
        while j < b.aliases.len() {
            if let Some(k) = first_byte_bucket(b.aliases[j].as_bytes()[0]) {
                table[k] |= bit;
            }
            j += 1;
        }
        i += 1;
    }
    table
}

const FIRST_BYTE_BOOK_MASK: [u128; 36] = build_first_byte_mask();

#[inline]
fn eq_ignore_ascii_ws_case(a: &str, b: &str) -> bool {
    let mut ia = a.bytes().filter(|c| !c.is_ascii_whitespace());
    let mut ib = b.bytes().filter(|c| !c.is_ascii_whitespace());
    loop {
        match (ia.next(), ib.next()) {
            (Some(x), Some(y)) => {
                if !x.eq_ignore_ascii_case(&y) {
                    return false;
                }
            }
            (None, None) => return true,
            _ => return false,
        }
    }
}

pub fn lookup_book(raw: &str) -> Option<&'static BookMeta> {
    let trimmed = raw.trim().trim_end_matches('.');
    let bytes = trimmed.as_bytes();
    if bytes.is_empty() {
        return None;
    }
    if bytes.len() == 3 {
        if let Some(hit) = lookup_usfm3(bytes) {
            return Some(hit);
        }
    }
    let first = bytes[0];
    let mut mask = FIRST_BYTE_BOOK_MASK[first_byte_bucket(first)?];
    while mask != 0 {
        let idx = mask.trailing_zeros() as usize;
        mask &= mask - 1;
        let b = &BOOKS[idx];
        if (b.name.len() == bytes.len() && b.name.eq_ignore_ascii_case(trimmed))
            || b.aliases.iter().any(|a| {
                a.as_bytes()[0].eq_ignore_ascii_case(&first) && eq_ignore_ascii_ws_case(a, trimmed)
            })
        {
            return Some(b);
        }
    }
    None
}

pub fn books_catalog_json() -> String {
    let mut out = String::with_capacity(BOOKS.len() * 110);
    out.push('[');
    for (i, b) in BOOKS.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        out.push_str("{\"code\":");
        push_json_escaped(&mut out, b.code);
        out.push_str(",\"short\":");
        push_json_escaped(&mut out, b.short);
        out.push_str(",\"name\":");
        push_json_escaped(&mut out, b.name);
        out.push_str(",\"aliases\":");
        let aliases: Vec<String> = b.aliases.iter().map(|s| (*s).to_string()).collect();
        push_json_str_array(&mut out, &aliases);
        out.push_str(",\"testament\":");
        push_json_escaped(&mut out, b.testament);
        out.push_str(",\"section\":");
        push_json_escaped(&mut out, b.section);
        out.push_str(",\"chapters\":");
        push_json_usize(&mut out, b.chapters as usize);
        out.push_str(",\"order\":");
        push_json_usize(&mut out, b.order);
        out.push('}');
    }
    out.push(']');
    out
}
