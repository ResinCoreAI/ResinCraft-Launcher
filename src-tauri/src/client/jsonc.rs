//! Changing values in a JSON file with comments in place: only the text of each value changes, so comments, spacing,
//! order and keys nobody here knows stay as they are. Values are named by dotted paths (`elements.fps.x`,
//! `zoom.level`), as Resin HUD's and Resin Tweaks' own editors name them. A path that isn't in the file yet goes into
//! the deepest object that is, as nested objects where needed.

use std::collections::BTreeMap;

use anyhow::{bail, Result};
use serde_json::Value;

/// Where things are in the text: every value that isn't an object (path, start, end) and every object (path, the
/// position just after `{`, the position of `}`, where its last member ends).
#[derive(Default)]
struct Scan {
    values: Vec<(String, usize, usize)>,
    objects: Vec<(String, usize, usize, Option<usize>)>,
}

struct Parser<'a> {
    s: &'a [u8],
    out: Scan,
}

fn join(parent: &str, key: &str) -> String {
    if parent.is_empty() {
        key.to_string()
    } else {
        format!("{parent}.{key}")
    }
}

impl<'a> Parser<'a> {
    fn ws(&self, mut i: usize) -> usize {
        let s = self.s;
        while i < s.len() {
            match s[i] {
                b' ' | b'\t' | b'\r' | b'\n' => i += 1,
                b'/' if s.get(i + 1) == Some(&b'/') => {
                    while i < s.len() && s[i] != b'\n' {
                        i += 1;
                    }
                }
                b'/' if s.get(i + 1) == Some(&b'*') => {
                    i += 2;
                    while i + 1 < s.len() && !(s[i] == b'*' && s[i + 1] == b'/') {
                        i += 1;
                    }
                    i = (i + 2).min(s.len());
                }
                b'#' => {
                    while i < s.len() && s[i] != b'\n' {
                        i += 1;
                    }
                }
                _ => break,
            }
        }
        i
    }

    fn string_end(&self, mut i: usize) -> Result<usize> {
        // `i` is at the opening quote.
        i += 1;
        while i < self.s.len() {
            match self.s[i] {
                b'\\' => i += 2,
                b'"' => return Ok(i + 1),
                _ => i += 1,
            }
        }
        bail!("a string doesn't end")
    }

    fn value(&mut self, i: usize, path: &str, record: bool) -> Result<usize> {
        let i = self.ws(i);
        let Some(&c) = self.s.get(i) else { bail!("a value is missing") };
        match c {
            b'{' => self.object(i, path, record),
            b'[' => {
                let mut j = self.ws(i + 1);
                if self.s.get(j) != Some(&b']') {
                    loop {
                        j = self.value(j, path, false)?;
                        j = self.ws(j);
                        match self.s.get(j) {
                            Some(b',') => {
                                j = self.ws(j + 1);
                                if self.s.get(j) == Some(&b']') {
                                    break;
                                }
                            }
                            Some(b']') => break,
                            _ => bail!("a list doesn't end"),
                        }
                    }
                }
                if record {
                    self.out.values.push((path.to_string(), i, j + 1));
                }
                Ok(j + 1)
            }
            b'"' => {
                let end = self.string_end(i)?;
                if record {
                    self.out.values.push((path.to_string(), i, end));
                }
                Ok(end)
            }
            _ => {
                let mut j = i;
                while j < self.s.len() && !matches!(self.s[j], b',' | b'}' | b']' | b' ' | b'\t' | b'\r' | b'\n' | b'/' | b'#') {
                    j += 1;
                }
                if j == i {
                    bail!("a value is missing");
                }
                if record {
                    self.out.values.push((path.to_string(), i, j));
                }
                Ok(j)
            }
        }
    }

    fn object(&mut self, open: usize, path: &str, record: bool) -> Result<usize> {
        let mut i = self.ws(open + 1);
        let mut last = None;
        loop {
            match self.s.get(i) {
                Some(b'}') => break,
                Some(b'"') => {
                    let kend = self.string_end(i)?;
                    let key: String = serde_json::from_slice(&self.s[i..kend])?;
                    i = self.ws(kend);
                    if self.s.get(i) != Some(&b':') {
                        bail!("a key has no value");
                    }
                    let end = self.value(i + 1, &join(path, &key), record)?;
                    last = Some(end);
                    i = self.ws(end);
                    match self.s.get(i) {
                        Some(b',') => i = self.ws(i + 1),
                        Some(b'}') => break,
                        _ => bail!("an object doesn't end"),
                    }
                }
                _ => bail!("an object doesn't end"),
            }
        }
        if record {
            self.out.objects.push((path.to_string(), open + 1, i, last));
        }
        Ok(i + 1)
    }
}

fn scan(text: &str) -> Result<Scan> {
    let mut p = Parser { s: text.as_bytes(), out: Scan::default() };
    let start = p.ws(0);
    if p.s.get(start) != Some(&b'{') {
        bail!("not a JSON object");
    }
    p.object(start, "", true)?;
    Ok(p.out)
}

/// The indentation of the line `pos` is on.
fn indent_at(text: &str, pos: usize) -> String {
    let line = text[..pos].rfind('\n').map(|n| n + 1).unwrap_or(0);
    text[line..].chars().take_while(|c| *c == ' ' || *c == '\t').collect()
}

/// `segments` → `"a": {"b": value}` (nested objects for every segment but the last).
fn nested(segments: &[&str], value: &Value) -> String {
    let mut v = value.clone();
    for seg in segments[1..].iter().rev() {
        let mut m = serde_json::Map::new();
        m.insert((*seg).to_string(), v);
        v = Value::Object(m);
    }
    format!("{}: {}", Value::String(segments[0].to_string()), v)
}

/// Sets each path to its value, keeping everything else in the text. Fails, changing nothing, when the text isn't
/// a JSON object (an empty text counts as `{}`).
pub fn set_paths(text: &str, values: &[(String, Value)]) -> Result<String> {
    let mut text = if text.trim().is_empty() { "{\n}\n".to_string() } else { text.to_string() };
    for (path, value) in values {
        let s = scan(&text)?;
        if let Some((_, start, end)) = s.values.iter().find(|(p, ..)| p == path) {
            let new = value.to_string();
            if text[*start..*end] != new {
                text.replace_range(*start..*end, &new);
            }
            continue;
        }
        if s.objects.iter().any(|(p, ..)| p == path) {
            // An object where a value is wanted: left alone.
            continue;
        }
        // The deepest object on the path that's already there.
        let segs: Vec<&str> = path.split('.').collect();
        let mut depth = segs.len() - 1;
        let found = loop {
            let parent = segs[..depth].join(".");
            if let Some(o) = s.objects.iter().find(|(p, ..)| *p == parent) {
                break Some((o.clone(), depth));
            }
            if s.values.iter().any(|(p, ..)| *p == parent) {
                // A value where an object would have to go: left alone.
                break None;
            }
            if depth == 0 {
                break None;
            }
            depth -= 1;
        };
        let Some(((_, open, close, last), depth)) = found else { continue };
        let base = indent_at(&text, close);
        let inner = format!("{base}  ");
        let member = nested(&segs[depth..], value);
        match last {
            Some(end) => {
                // A comment after the last member stays on its line: the comma goes after the value, the new member
                // on a line of its own.
                let line_end = text[end..].find('\n').map(|n| end + n).unwrap_or(text.len());
                let rest = text[end..line_end].trim();
                if line_end < close && (rest.is_empty() || rest.starts_with("//") || rest.starts_with('#')) {
                    text.insert_str(line_end, &format!("\n{inner}{member}"));
                    text.insert(end, ',');
                } else {
                    text.insert_str(end, &format!(",\n{inner}{member}"));
                }
            }
            None => {
                let between = &text[open..close];
                let replaced = if between.trim().is_empty() { format!("\n{inner}{member}\n{base}") } else { format!("{between}\n{inner}{member}\n{base}") };
                text.replace_range(open..close, &replaced);
            }
        }
    }
    Ok(text)
}

/// Every value in the text that isn't an object, by dotted path (lists as lists). Nothing when it isn't JSON.
pub fn read_paths(text: &str) -> BTreeMap<String, Value> {
    let Ok(s) = scan(text) else { return BTreeMap::new() };
    s.values
        .into_iter()
        .filter_map(|(p, a, b)| serde_json::from_str::<Value>(&text[a..b]).ok().map(|v| (p, v)))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const TWEAKS: &str = "{\n  // Hold the Zoom key.\n  \"zoom\": {\n    \"enabled\": true,\n    // How close.\n    \"level\": 4.0\n  },\n  \"chat\": {\n    \"timestampFormat\": \"HH:mm\" // a Java pattern\n  }\n}\n";

    #[test]
    fn changes_values_and_keeps_comments() {
        let out = set_paths(TWEAKS, &[("zoom.level".into(), json!(6.5)), ("chat.timestampFormat".into(), json!("HH:mm:ss"))]).unwrap();
        assert!(out.contains("// Hold the Zoom key.") && out.contains("// How close.") && out.contains("// a Java pattern"));
        assert!(out.contains("\"level\": 6.5,") || out.contains("\"level\": 6.5\n"));
        assert!(out.contains("\"timestampFormat\": \"HH:mm:ss\" // a Java pattern"));
        let back = read_paths(&out);
        assert_eq!(back["zoom.level"], json!(6.5));
        assert_eq!(back["zoom.enabled"], json!(true));
    }

    #[test]
    fn adds_what_is_missing_where_it_belongs() {
        let out = set_paths(TWEAKS, &[("zoom.smooth".into(), json!(false)), ("fullbright.enabled".into(), json!(true)), ("elements.fps.x".into(), json!(2))]).unwrap();
        let back = read_paths(&out);
        assert_eq!(back["zoom.smooth"], json!(false));
        assert_eq!(back["fullbright.enabled"], json!(true));
        assert_eq!(back["elements.fps.x"], json!(2));
        assert_eq!(back["zoom.level"], json!(4.0), "the rest stays");
        assert!(out.contains("// How close."));
        // Still plain JSON once the comments are gone.
        let plain: String = out.lines().map(|l| l.split("//").next().unwrap()).collect::<Vec<_>>().join("\n");
        let v: Value = serde_json::from_str(&plain).unwrap();
        assert_eq!(v["zoom"]["smooth"], json!(false));
    }

    #[test]
    fn starts_a_file_that_isnt_there() {
        let out = set_paths("", &[("enabled".into(), json!(true)), ("elements.fps.anchor".into(), json!("top_left"))]).unwrap();
        let v: Value = serde_json::from_str(&out).unwrap();
        assert_eq!(v, json!({ "enabled": true, "elements": { "fps": { "anchor": "top_left" } } }));
    }

    #[test]
    fn leaves_broken_files_alone() {
        assert!(set_paths("{ \"a\": ", &[("a".into(), json!(1))]).is_err());
        assert!(read_paths("not json").is_empty());
        // An object where a value is asked for stays an object.
        let out = set_paths("{\"zoom\": {\"level\": 2}}", &[("zoom".into(), json!(true))]).unwrap();
        assert_eq!(read_paths(&out)["zoom.level"], json!(2));
    }
}
