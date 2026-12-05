//! The bisect helper: when no rule explains a crash, it finds the mod behind it by halves. Each round turns off half
//! of the mods still suspected (keeping on what the other half needs), the player plays, and says whether it crashed:
//! the culprit is in the half that was on if it did, else in the half that was off. A pack of 200 mods takes about
//! eight rounds. Mods are turned off by renaming them `.jar.disabled`; Stop puts every mod back as it was.
//! State: `<instance>/crashfix/bisect.json`.

use std::collections::BTreeSet;
use std::path::Path;

use anyhow::{bail, Result};
use serde::{Deserialize, Serialize};

use super::scan::{self, ModJar};

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct State {
    /// The jars that were on when it began (all go back on at the end).
    pub original: Vec<String>,
    /// The jars that may still be the cause.
    pub suspects: Vec<String>,
    /// The suspects on in this round.
    pub testing: Vec<String>,
    /// Rounds reported so far.
    pub step: u32,
    /// The jar found, when done.
    pub culprit: Option<String>,
    /// Finished: with a culprit, or none (the crash happened with every suspect off, so it isn't one mod).
    pub done: bool,
    /// The suspects come from a round that crashed (the start's crash counts), so one left alone is the culprit. One
    /// left only because every other round worked is tested once more on its own.
    #[serde(default)]
    pub confirmed: bool,
    /// What each jar needs, by file (read once at the start).
    #[serde(default)]
    pub needs: Vec<(String, Vec<String>)>,
    /// Names to show, by file.
    #[serde(default)]
    pub names: Vec<(String, String)>,
}

/// What the window shows.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub step: u32,
    /// About how many rounds it takes in all.
    pub steps: u32,
    pub suspects: usize,
    /// Mods on and off in this round (of the ones it began with).
    pub on: usize,
    pub off: usize,
    pub done: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub culprit: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub culprit_file: Option<String>,
    /// Mods turned on again because a mod being tested needs them (shown once, after a crash that says so).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub back_on: Vec<String>,
}

fn file(instance_dir: &Path) -> std::path::PathBuf {
    super::undo::dir(instance_dir).join("bisect.json")
}

pub fn load(instance_dir: &Path) -> Option<State> {
    std::fs::read(file(instance_dir)).ok().and_then(|b| serde_json::from_slice(&b).ok())
}

fn save(instance_dir: &Path, s: &State) -> Result<()> {
    std::fs::create_dir_all(super::undo::dir(instance_dir))?;
    std::fs::write(file(instance_dir), serde_json::to_vec_pretty(s)?)?;
    Ok(())
}

fn ceil_log2(n: usize) -> u32 {
    if n <= 1 {
        0
    } else {
        usize::BITS - (n - 1).leading_zeros()
    }
}

impl State {
    fn name_of(&self, f: &str) -> String {
        self.names.iter().find(|(x, _)| x == f).map(|(_, n)| n.clone()).unwrap_or_else(|| f.trim_end_matches(".jar").to_string())
    }

    fn jars(&self) -> Vec<ModJar> {
        // Only what `needed_by` uses: the file, and ids standing for the file names that provide them.
        let id = |f: &str| format!("file:{}", f.to_lowercase());
        self.needs.iter().map(|(f, n)| ModJar { file: f.clone(), ids: vec![id(f)], needs: n.iter().map(|d| id(d)).collect(), ..Default::default() }).collect()
    }

    /// The jars that should be on now.
    pub fn wanted_on(&self) -> BTreeSet<String> {
        if self.done {
            return self.original.iter().filter(|f| Some(*f) != self.culprit.as_ref()).cloned().collect();
        }
        let sus: BTreeSet<&String> = self.suspects.iter().collect();
        self.original.iter().filter(|f| !sus.contains(f) || self.testing.contains(f)).cloned().collect()
    }

    /// Picks the half of the suspects to test next (with what they need), or finishes.
    fn next_round(&mut self) {
        if self.suspects.len() == 1 && !self.confirmed {
            self.testing = self.suspects.clone();
            return;
        }
        if self.suspects.len() <= 1 {
            self.done = true;
            self.culprit = self.suspects.first().cloned();
            self.testing.clear();
            return;
        }
        let half: BTreeSet<String> = self.suspects[..self.suspects.len().div_ceil(2)].iter().cloned().collect();
        let deps = scan::needed_by(&self.jars(), &half);
        let mut testing: Vec<String> = self.suspects.iter().filter(|f| half.contains(*f) || deps.contains(*f)).cloned().collect();
        // Dependencies pulled in the whole other half: test the half alone, or it never narrows.
        if testing.len() == self.suspects.len() {
            testing = self.suspects.iter().filter(|f| half.contains(*f)).cloned().collect();
        }
        self.testing = testing;
    }

    pub fn view(&self, back_on: Vec<String>) -> View {
        let on = self.wanted_on().len();
        View {
            step: self.step,
            steps: self.step + ceil_log2(self.suspects.len()),
            suspects: self.suspects.len(),
            on,
            off: self.original.len() - on,
            done: self.done,
            culprit: self.culprit.as_ref().map(|f| self.name_of(f)),
            culprit_file: self.culprit.clone(),
            back_on,
        }
    }
}

/// Makes the mods folder match `on` (of `original`): renames `x.jar` ↔ `x.jar.disabled`. A name in the way stops it.
pub fn set_on(mods: &Path, original: &[String], on: &BTreeSet<String>) -> Result<()> {
    for f in original {
        let (jar, off) = (mods.join(f), mods.join(format!("{f}.disabled")));
        let want = on.contains(f);
        if want && !jar.exists() && off.exists() {
            std::fs::rename(&off, &jar)?;
        } else if !want && jar.exists() {
            if off.exists() {
                bail!("{f}.disabled is in the way: move it out of the mods folder and try again");
            }
            std::fs::rename(&jar, &off)?;
        }
    }
    Ok(())
}

/// Starts: every mod that is on is a suspect, and the first round is set up.
pub fn start(mods: &Path, instance_dir: &Path) -> Result<View> {
    if let Some(s) = load(instance_dir) {
        if !s.done {
            return Ok(s.view(Vec::new()));
        }
    }
    let jars = scan::scan(mods);
    if jars.len() < 2 {
        bail!("There are too few mods to test: turn the one mod off in the Content tab instead.");
    }
    let mut s = State {
        original: jars.iter().map(|j| j.file.clone()).collect(),
        suspects: jars.iter().map(|j| j.file.clone()).collect(),
        needs: jars.iter().map(|j| (j.file.clone(), j.needs.iter().filter_map(|id| scan::by_id(&jars, id)).map(|d| d.file.clone()).collect())).collect(),
        names: jars.iter().map(|j| (j.file.clone(), j.shown())).collect(),
        confirmed: true,
        ..Default::default()
    };
    s.next_round();
    set_on(mods, &s.original, &s.wanted_on())?;
    save(instance_dir, &s)?;
    Ok(s.view(Vec::new()))
}

/// The player played this round: `crashed` or not. Narrows the suspects and sets up the next round (or finishes, with
/// only the culprit off).
pub fn report(mods: &Path, instance_dir: &Path, crashed: bool) -> Result<View> {
    let Some(mut s) = load(instance_dir) else { bail!("No mod test is running") };
    if s.done {
        return Ok(s.view(Vec::new()));
    }
    s.suspects = if crashed { s.testing.clone() } else { s.suspects.iter().filter(|f| !s.testing.contains(f)).cloned().collect() };
    s.step += 1;
    s.confirmed = crashed;
    if s.suspects.is_empty() {
        s.done = true;
        s.culprit = None;
    } else {
        s.next_round();
    }
    set_on(mods, &s.original, &s.wanted_on())?;
    save(instance_dir, &s)?;
    Ok(s.view(Vec::new()))
}

/// After a crash in a round: mods a tested mod needs (by mod id, from the loader's "missing" message) that this round
/// turned off go back on and join the round. Their names, if any (the round is then played again, not counted).
pub fn needs_back(mods: &Path, instance_dir: &Path, missing_ids: &[String]) -> Result<Vec<String>> {
    let Some(mut s) = load(instance_dir) else { return Ok(Vec::new()) };
    if s.done || missing_ids.is_empty() {
        return Ok(Vec::new());
    }
    let on = s.wanted_on();
    let mut back = Vec::new();
    for f in s.original.clone() {
        if on.contains(&f) {
            continue;
        }
        let ids = scan::read_jar(&mods.join(format!("{f}.disabled"))).ids;
        // The disabled file still holds the jar's metadata.
        if ids.iter().any(|i| missing_ids.iter().any(|m| m.eq_ignore_ascii_case(i))) {
            s.testing.push(f.clone());
            if !s.suspects.contains(&f) {
                s.suspects.push(f.clone());
            }
            back.push(s.name_of(&f));
        }
    }
    if back.is_empty() {
        return Ok(back);
    }
    set_on(mods, &s.original, &s.wanted_on())?;
    save(instance_dir, &s)?;
    Ok(back)
}

/// Stops: every mod goes back as it was before the test (`keep_culprit_off` leaves the one found turned off).
pub fn stop(mods: &Path, instance_dir: &Path, keep_culprit_off: bool) -> Result<()> {
    let Some(s) = load(instance_dir) else { return Ok(()) };
    let on: BTreeSet<String> = s.original.iter().filter(|f| !(keep_culprit_off && s.done && Some(*f) == s.culprit.as_ref())).cloned().collect();
    set_on(mods, &s.original, &on)?;
    std::fs::remove_file(file(instance_dir))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn jar(dir: &Path, file: &str, id: &str, depends: &[&str]) {
        let mut z = zip::ZipWriter::new(std::fs::File::create(dir.join(file)).unwrap());
        z.start_file("fabric.mod.json", zip::write::SimpleFileOptions::default()).unwrap();
        let deps: Vec<String> = depends.iter().map(|d| format!("\"{d}\":\"*\"")).collect();
        write!(z, "{{\"schemaVersion\":1,\"id\":\"{id}\",\"version\":\"1.0\",\"depends\":{{{}}}}}", deps.join(",")).unwrap();
        z.finish().unwrap();
    }

    fn on(mods: &Path) -> Vec<String> {
        let mut v: Vec<String> = std::fs::read_dir(mods).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| n.ends_with(".jar")).collect();
        v.sort();
        v
    }

    /// Plays rounds against a crash that happens whenever `bad` is on; returns the view at the end.
    fn find(mods: &Path, inst: &Path, bad: &str) -> View {
        let mut v = start(mods, inst).unwrap();
        for _ in 0..20 {
            if v.done {
                return v;
            }
            let crashed = on(mods).iter().any(|f| f == bad);
            v = report(mods, inst, crashed).unwrap();
        }
        panic!("never finished");
    }

    #[test]
    fn finds_the_mod_by_halves_keeps_dependencies_and_undoes() {
        let root = std::env::temp_dir().join(format!("rc-bisect-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let mods = root.join("minecraft/mods");
        std::fs::create_dir_all(&mods).unwrap();
        for i in 0..9 {
            jar(&mods, &format!("m{i}.jar"), &format!("m{i}"), &[]);
        }
        // a.jar needs lib.jar: whenever a.jar is on, so is lib.jar.
        jar(&mods, "a.jar", "a", &["lib"]);
        jar(&mods, "lib.jar", "lib", &[]);
        std::fs::write(mods.join("old.jar.disabled"), "x").unwrap();
        let all = on(&mods);
        assert_eq!(all.len(), 11);

        let v = start(&mods, &root).unwrap();
        assert_eq!((v.step, v.steps, v.on + v.off), (0, 4, 11));
        let now = on(&mods);
        assert!(!now.contains(&"a.jar".to_string()) || now.contains(&"lib.jar".to_string()));
        // Stop puts it all back.
        stop(&mods, &root, false).unwrap();
        assert_eq!(on(&mods), all);
        assert!(load(&root).is_none());

        let v = find(&mods, &root, "m6.jar");
        assert_eq!((v.done, v.culprit_file.as_deref(), v.culprit.as_deref()), (true, Some("m6.jar"), Some("m6")));
        // Finished: only the culprit is off. Keeping it off ends the test.
        assert_eq!(on(&mods), all.iter().filter(|f| *f != "m6.jar").cloned().collect::<Vec<_>>());
        stop(&mods, &root, true).unwrap();
        assert!(mods.join("m6.jar.disabled").exists() && mods.join("old.jar.disabled").exists());
        std::fs::rename(mods.join("m6.jar.disabled"), mods.join("m6.jar")).unwrap();

        // A crash with no suspect on isn't one mod.
        let mut v = start(&mods, &root).unwrap();
        while !v.done {
            v = report(&mods, &root, false).unwrap();
        }
        assert_eq!((v.done, v.culprit.clone()), (true, None));
        stop(&mods, &root, true).unwrap();
        assert_eq!(on(&mods), all);

        // A mod turned off that a tested one needs comes back on, by id.
        start(&mods, &root).unwrap();
        let off: Vec<String> = all.iter().filter(|f| !on(&mods).contains(f)).cloned().collect();
        let id = off[0].trim_end_matches(".jar").to_string();
        assert_eq!(needs_back(&mods, &root, &[id.clone()]).unwrap(), [id.clone()]);
        assert!(on(&mods).contains(&off[0]));
        stop(&mods, &root, false).unwrap();
        assert_eq!(on(&mods), all);
        let _ = std::fs::remove_dir_all(&root);
    }
}
