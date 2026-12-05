//! The version a mod asked for, as the loaders word it: Fabric's "0.18.0 or later", "1.2.x", ">=0.5 <0.6"; Forge's
//! Maven ranges "[4.4,)", "[1.0,2.0)"; NeoForge's "4.4 or above". Used to pick the version of a mod that fits
//! when another mod needs it in a version the instance doesn't have.

use std::cmp::Ordering;

use crate::game::loaders::compare_versions;

#[derive(Debug, Clone, PartialEq)]
enum Rule {
    /// Ordering the version must have against this one (any of them).
    Cmp(String, Vec<Ordering>),
    /// Starts with these dotted parts ("1.2.x", "~1.2", "^1").
    Prefix(Vec<String>),
}

/// A set of rules that must all hold. Empty: any version.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Range(Vec<Rule>);

fn parts(v: &str) -> Vec<String> {
    v.split('.').map(str::to_string).collect()
}

/// The dotted version at the start of a word ("4.4" of "4.4,").
fn version_word(w: &str) -> Option<String> {
    let w = w.trim().trim_matches(|c: char| c == '\'' || c == '"' || c == ',' || c == '!');
    w.chars().next().filter(|c| c.is_ascii_digit()).map(|_| w.to_string())
}

impl Range {
    /// Reads what a loader said a mod wants. None when it can't be read.
    pub fn parse(text: &str) -> Option<Range> {
        let t = text.trim().trim_start_matches("version ").trim();
        if t.is_empty() || t == "*" || t.eq_ignore_ascii_case("any version") {
            return Some(Range::default());
        }
        // Maven ranges: [a,b), (a,], [a] and several joined by commas: "[1.0,2.0),[3.0,)" (only the first is used).
        if t.starts_with('[') || t.starts_with('(') {
            let end = t.find([']', ')'])?;
            let (open, inner, close) = (&t[..1], &t[1..end], &t[end..end + 1]);
            let mut rules = Vec::new();
            match inner.split_once(',') {
                None => rules.push(Rule::Cmp(inner.trim().to_string(), vec![Ordering::Equal])),
                Some((lo, hi)) => {
                    if !lo.trim().is_empty() {
                        let mut ok = vec![Ordering::Greater];
                        if open == "[" {
                            ok.push(Ordering::Equal);
                        }
                        rules.push(Rule::Cmp(lo.trim().to_string(), ok));
                    }
                    if !hi.trim().is_empty() {
                        let mut ok = vec![Ordering::Less];
                        if close == "]" {
                            ok.push(Ordering::Equal);
                        }
                        rules.push(Rule::Cmp(hi.trim().to_string(), ok));
                    }
                }
            }
            return Some(Range(rules));
        }
        let mut rules = Vec::new();
        // "between 1.0 and 2.0" (2.0 not included).
        if let Some(rest) = t.strip_prefix("between ") {
            let (lo, hi) = rest.split_once(" and ")?;
            rules.push(Rule::Cmp(version_word(lo)?, vec![Ordering::Greater, Ordering::Equal]));
            rules.push(Rule::Cmp(version_word(hi.split_whitespace().next()?)?, vec![Ordering::Less]));
            return Some(Range(rules));
        }
        for part in t.split(" and ").flat_map(|p| p.split(", ")) {
            let p = part.trim();
            let words: Vec<&str> = p.split_whitespace().collect();
            let rule = match words.as_slice() {
                [v, "or", "later" | "above" | "newer" | "higher"] => Rule::Cmp(version_word(v)?, vec![Ordering::Greater, Ordering::Equal]),
                [v, "or", "earlier" | "below" | "older" | "lower"] => Rule::Cmp(version_word(v)?, vec![Ordering::Less, Ordering::Equal]),
                ["later" | "newer" | "higher", "than", v] | ["after", v] | ["above", v] => Rule::Cmp(version_word(v)?, vec![Ordering::Greater]),
                ["earlier" | "older" | "lower", "than", v] | ["before", v] | ["below", v] => Rule::Cmp(version_word(v)?, vec![Ordering::Less]),
                _ => {
                    // Predicates: ">=0.5 <0.6", "~1.2", "^1", "1.2.x", "1.2.3".
                    let mut out = Vec::new();
                    for w in words {
                        let (op, v) = match w {
                            _ if w.starts_with(">=") => (">=", &w[2..]),
                            _ if w.starts_with("<=") => ("<=", &w[2..]),
                            _ if w.starts_with('>') => (">", &w[1..]),
                            _ if w.starts_with('<') => ("<", &w[1..]),
                            _ if w.starts_with('=') => ("=", &w[1..]),
                            _ if w.starts_with('~') => ("~", &w[1..]),
                            _ if w.starts_with('^') => ("^", &w[1..]),
                            _ => ("=", w),
                        };
                        let v = version_word(v)?;
                        out.push(match op {
                            ">=" => Rule::Cmp(v, vec![Ordering::Greater, Ordering::Equal]),
                            "<=" => Rule::Cmp(v, vec![Ordering::Less, Ordering::Equal]),
                            ">" => Rule::Cmp(v, vec![Ordering::Greater]),
                            "<" => Rule::Cmp(v, vec![Ordering::Less]),
                            "~" => Rule::Prefix(parts(&v).into_iter().take(2).collect()),
                            "^" => Rule::Prefix(parts(&v).into_iter().take(1).collect()),
                            _ if v.ends_with(".x") || v.ends_with(".*") => Rule::Prefix(parts(&v[..v.len() - 2])),
                            _ => Rule::Cmp(v, vec![Ordering::Equal]),
                        });
                    }
                    rules.extend(out);
                    continue;
                }
            };
            rules.push(rule);
        }
        (!rules.is_empty()).then_some(Range(rules))
    }

    /// Whether version `v` (the mod's own version, without its "+build" part) fits.
    pub fn allows(&self, v: &str) -> bool {
        let v = v.split('+').next().unwrap_or(v);
        self.0.iter().all(|r| match r {
            Rule::Cmp(want, ok) => ok.contains(&compare_versions(v, want.split('+').next().unwrap_or(want))),
            Rule::Prefix(p) => {
                let have = parts(v);
                p.iter().enumerate().all(|(i, x)| have.get(i).is_some_and(|h| h == x || h.split('-').next() == Some(x.as_str())))
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ok(range: &str, v: &str) -> bool {
        Range::parse(range).unwrap_or_else(|| panic!("can't read {range}")).allows(v)
    }

    #[test]
    fn fabric_words() {
        assert!(ok("0.18.0 or later", "0.18.0") && ok("0.18.0 or later", "0.19.2") && !ok("0.18.0 or later", "0.16.5"));
        assert!(ok("1.12.0 or earlier", "1.11") && !ok("1.12.0 or earlier", "1.13"));
        assert!(ok("version 0.5.x", "0.5.8") && !ok("0.5.x", "0.6.0"));
        assert!(ok("later than 2.0", "2.1") && !ok("later than 2.0", "2.0"));
        assert!(ok("any version", "9"));
        assert!(ok("between 1.0 and 2.0", "1.5") && !ok("between 1.0 and 2.0", "2.0"));
        assert!(ok("0.5.0 or later and 0.6.0 or earlier", "0.5.3") && !ok("0.5.0 or later and 0.6.0 or earlier", "0.7"));
    }

    #[test]
    fn predicates() {
        assert!(ok(">=0.5 <0.6", "0.5.11") && !ok(">=0.5 <0.6", "0.6.0"));
        assert!(ok("~1.2", "1.2.9") && !ok("~1.2", "1.3.0"));
        assert!(ok("^3", "3.9") && !ok("^3", "4.0"));
        assert!(ok("1.2.3", "1.2.3+mc1.20.1") && !ok("1.2.3", "1.2.4"));
    }

    #[test]
    fn maven_ranges_and_neoforge_words() {
        assert!(ok("[4.4,)", "4.4.2") && !ok("[4.4,)", "4.3"));
        assert!(ok("[1.0,2.0)", "1.9.9") && !ok("[1.0,2.0)", "2.0"));
        assert!(ok("(,5.0]", "5.0") && !ok("(,5.0]", "5.1"));
        assert!(ok("[47.1.3]", "47.1.3") && !ok("[47.1.3]", "47.1.4"));
        assert!(ok("4.4 or above", "4.7") && !ok("4.4 or above", "4.3.9"));
        assert!(Range::parse("whatever this is").is_none());
    }
}
