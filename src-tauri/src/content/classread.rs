//! Safety Mode's class reader: what a mod's code really does, read from its class files (the JVM's class file format
//! and instruction set, written from the specification). The mod scan (scan.rs) uses it to see past text a mod hides:
//!
//! - **Calls** each method makes that matter for malware: starting programs, loading code at run time, the network,
//!   reading files, reflection by name.
//! - **Built text**: strings a method puts together while it runs, from `new byte[]{…}` / `char[]` arrays,
//!   `StringBuilder` chains, reversed strings, Base64, and simple XOR loops (also in a helper method of the same
//!   class called with a constant, a common way to hide text). A small interpreter runs one method at a time, on
//!   known values only, with a step limit; anything it can't follow ends that path.
//! - **Instructions**, readable, for the "Show what it does" view.
//!
//! Malformed or hostile input never panics: every read is checked, and work is capped.

use std::collections::HashMap;

/// One method's findings.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct MethodInfo {
    /// "run()V".
    pub name: String,
    /// Calls that matter, readable ("java/lang/ProcessBuilder.start()Ljava/lang/Process;").
    pub calls: Vec<String>,
    /// What those calls are (CALL_* bits).
    pub caps: u32,
    /// String constants it loads.
    pub consts: Vec<String>,
    /// Text it builds while running (decoded).
    pub built: Vec<String>,
    /// Readable instructions.
    pub code: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct ClassInfo {
    /// "a/b/C".
    pub name: String,
    pub methods: Vec<MethodInfo>,
}

pub const CALL_EXEC: u32 = 1;
pub const CALL_LOAD: u32 = 1 << 1;
pub const CALL_NET: u32 = 1 << 2;
pub const CALL_FILE: u32 = 1 << 3;
pub const CALL_REFLECT: u32 = 1 << 4;

/// Calls that matter: owner, method name ("" any), and what it is.
const CALLS: &[(&str, &str, u32)] = &[
    ("java/lang/Runtime", "exec", CALL_EXEC),
    ("java/lang/ProcessBuilder", "<init>", CALL_EXEC),
    ("java/lang/ProcessBuilder", "start", CALL_EXEC),
    ("java/lang/ProcessBuilder", "command", CALL_EXEC),
    ("java/lang/ClassLoader", "defineClass", CALL_LOAD),
    ("java/lang/invoke/MethodHandles$Lookup", "defineClass", CALL_LOAD),
    ("java/lang/invoke/MethodHandles$Lookup", "defineHiddenClass", CALL_LOAD),
    ("java/net/URLClassLoader", "<init>", CALL_LOAD),
    ("java/net/URLClassLoader", "newInstance", CALL_LOAD),
    ("sun/misc/Unsafe", "defineClass", CALL_LOAD),
    ("sun/misc/Unsafe", "defineAnonymousClass", CALL_LOAD),
    ("java/lang/System", "load", CALL_LOAD),
    ("java/lang/System", "loadLibrary", CALL_LOAD),
    ("java/lang/Runtime", "load", CALL_LOAD),
    ("java/lang/Runtime", "loadLibrary", CALL_LOAD),
    ("java/net/URL", "openConnection", CALL_NET),
    ("java/net/URL", "openStream", CALL_NET),
    ("java/net/http/HttpClient", "send", CALL_NET),
    ("java/net/http/HttpClient", "sendAsync", CALL_NET),
    ("java/net/Socket", "<init>", CALL_NET),
    ("java/net/HttpURLConnection", "getOutputStream", CALL_NET),
    ("java/net/URLConnection", "getOutputStream", CALL_NET),
    ("java/nio/file/Files", "readAllBytes", CALL_FILE),
    ("java/nio/file/Files", "readString", CALL_FILE),
    ("java/nio/file/Files", "readAllLines", CALL_FILE),
    ("java/nio/file/Files", "newInputStream", CALL_FILE),
    ("java/nio/file/Files", "walk", CALL_FILE),
    ("java/nio/file/Files", "copy", CALL_FILE),
    ("java/nio/file/Files", "delete", CALL_FILE),
    ("java/io/FileInputStream", "<init>", CALL_FILE),
    ("java/lang/Class", "forName", CALL_REFLECT),
    ("java/lang/reflect/Method", "invoke", CALL_REFLECT),
];

/// Bigger constant pools than this aren't real code worth reading.
const MAX_POOL: usize = 65_535;
/// Instructions shown per method.
const MAX_CODE_LINES: usize = 400;
/// Interpreter steps per method run (loops that decode text are short).
const MAX_STEPS: usize = 20_000;
/// Interpreter steps for the whole class.
const MAX_CLASS_STEPS: usize = 400_000;
const MAX_BUILT: usize = 64;

// ---------- Reading bytes ----------

struct R<'a> {
    b: &'a [u8],
    i: usize,
}

impl<'a> R<'a> {
    fn u1(&mut self) -> Option<u8> {
        let v = *self.b.get(self.i)?;
        self.i += 1;
        Some(v)
    }
    fn u2(&mut self) -> Option<u16> {
        Some(u16::from_be_bytes([self.u1()?, self.u1()?]))
    }
    fn u4(&mut self) -> Option<u32> {
        Some(u32::from_be_bytes([self.u1()?, self.u1()?, self.u1()?, self.u1()?]))
    }
    fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        let end = self.i.checked_add(n)?;
        let s = self.b.get(self.i..end)?;
        self.i = end;
        Some(s)
    }
}

#[derive(Debug, Clone, PartialEq)]
enum Cp {
    None,
    Utf8(String),
    Int(i32),
    Long(i64),
    Other,
    Class(u16),
    Str(u16),
    /// Field, method or interface method: class, name-and-type.
    Ref(u16, u16),
    NameType(u16, u16),
    /// (Invoke)Dynamic: name-and-type.
    Dynamic(u16),
}

/// Java's "modified UTF-8": like UTF-8, with surrogate pairs and 0xC0 0x80 for NUL; read leniently.
fn mutf8(b: &[u8]) -> String {
    let mut out = String::with_capacity(b.len());
    let mut i = 0;
    let mut units: Vec<u16> = Vec::with_capacity(b.len());
    while i < b.len() {
        let c = b[i];
        if c & 0x80 == 0 {
            units.push(c as u16);
            i += 1;
        } else if c & 0xE0 == 0xC0 && i + 1 < b.len() {
            units.push(((c as u16 & 0x1F) << 6) | (b[i + 1] as u16 & 0x3F));
            i += 2;
        } else if c & 0xF0 == 0xE0 && i + 2 < b.len() {
            units.push(((c as u16 & 0x0F) << 12) | ((b[i + 1] as u16 & 0x3F) << 6) | (b[i + 2] as u16 & 0x3F));
            i += 3;
        } else {
            units.push(0xFFFD);
            i += 1;
        }
    }
    out.push_str(&String::from_utf16_lossy(&units));
    out
}

struct Pool(Vec<Cp>);

impl Pool {
    fn get(&self, i: u16) -> &Cp {
        self.0.get(i as usize).unwrap_or(&Cp::None)
    }
    fn utf8(&self, i: u16) -> &str {
        match self.get(i) {
            Cp::Utf8(s) => s,
            _ => "",
        }
    }
    fn class(&self, i: u16) -> &str {
        match self.get(i) {
            Cp::Class(n) => self.utf8(*n),
            _ => "",
        }
    }
    /// (owner, name, descriptor) of a field or method reference.
    fn member(&self, i: u16) -> (&str, &str, &str) {
        match self.get(i) {
            Cp::Ref(c, nt) => match self.get(*nt) {
                Cp::NameType(n, d) => (self.class(*c), self.utf8(*n), self.utf8(*d)),
                _ => ("", "", ""),
            },
            Cp::Dynamic(nt) => match self.get(*nt) {
                Cp::NameType(n, d) => ("<dynamic>", self.utf8(*n), self.utf8(*d)),
                _ => ("", "", ""),
            },
            _ => ("", "", ""),
        }
    }
    fn text(&self, i: u16) -> String {
        match self.get(i) {
            Cp::Utf8(s) => s.clone(),
            Cp::Int(v) => v.to_string(),
            Cp::Long(v) => format!("{v}L"),
            Cp::Str(s) => format!("{:?}", clip(self.utf8(*s), 120)),
            Cp::Class(_) => self.class(i).to_string(),
            Cp::Ref(..) | Cp::Dynamic(_) => {
                let (o, n, d) = self.member(i);
                format!("{o}.{n}{d}")
            }
            _ => format!("#{i}"),
        }
    }
}

fn clip(s: &str, n: usize) -> String {
    if s.chars().count() <= n {
        s.to_string()
    } else {
        format!("{}…", s.chars().take(n).collect::<String>())
    }
}

struct Method {
    access: u16,
    name: String,
    desc: String,
    code: Vec<u8>,
    max_locals: usize,
}

struct Class {
    name: String,
    pool: Pool,
    methods: Vec<Method>,
}

fn parse(bytes: &[u8]) -> Option<Class> {
    let mut r = R { b: bytes, i: 0 };
    if r.u4()? != 0xCAFE_BABE {
        return None;
    }
    r.u2()?;
    r.u2()?;
    let count = r.u2()? as usize;
    if count == 0 || count > MAX_POOL {
        return None;
    }
    let mut pool = vec![Cp::None; count];
    let mut i = 1;
    while i < count {
        let tag = r.u1()?;
        pool[i] = match tag {
            1 => {
                let n = r.u2()? as usize;
                Cp::Utf8(mutf8(r.take(n)?))
            }
            3 => Cp::Int(r.u4()? as i32),
            4 => {
                r.u4()?;
                Cp::Other
            }
            5 | 6 => {
                let hi = r.u4()? as u64;
                let lo = r.u4()? as u64;
                let v = if tag == 5 { Cp::Long(((hi << 32) | lo) as i64) } else { Cp::Other };
                pool[i] = v;
                // Long and Double take two slots.
                i += 2;
                continue;
            }
            7 => Cp::Class(r.u2()?),
            8 => Cp::Str(r.u2()?),
            9..=11 => Cp::Ref(r.u2()?, r.u2()?),
            12 => Cp::NameType(r.u2()?, r.u2()?),
            15 => {
                r.u1()?;
                r.u2()?;
                Cp::Other
            }
            16 | 19 | 20 => {
                r.u2()?;
                Cp::Other
            }
            17 | 18 => {
                r.u2()?;
                Cp::Dynamic(r.u2()?)
            }
            _ => return None,
        };
        i += 1;
    }
    let pool = Pool(pool);
    r.u2()?;
    let this = r.u2()?;
    r.u2()?;
    let ifaces = r.u2()? as usize;
    r.take(ifaces.checked_mul(2)?)?;
    let skip_attrs = |r: &mut R| -> Option<()> {
        let n = r.u2()?;
        for _ in 0..n {
            r.u2()?;
            let len = r.u4()? as usize;
            r.take(len)?;
        }
        Some(())
    };
    let fields = r.u2()?;
    for _ in 0..fields {
        r.u2()?;
        r.u2()?;
        r.u2()?;
        skip_attrs(&mut r)?;
    }
    let count = r.u2()?;
    let mut methods = Vec::new();
    for _ in 0..count {
        let access = r.u2()?;
        let name = pool.utf8(r.u2()?).to_string();
        let desc = pool.utf8(r.u2()?).to_string();
        let attrs = r.u2()?;
        let mut code = Vec::new();
        let mut max_locals = 0;
        for _ in 0..attrs {
            let an = pool.utf8(r.u2()?).to_string();
            let len = r.u4()? as usize;
            let body = r.take(len)?;
            if an == "Code" {
                let mut c = R { b: body, i: 0 };
                c.u2()?;
                max_locals = c.u2()? as usize;
                let n = c.u4()? as usize;
                code = c.take(n)?.to_vec();
            }
        }
        methods.push(Method { access, name, desc, code, max_locals });
    }
    Some(Class { name: pool.class(this).to_string(), pool, methods })
}

// ---------- Instructions ----------

/// Opcode names (0x00–0xC9).
const NAMES: [&str; 202] = [
    "nop", "aconst_null", "iconst_m1", "iconst_0", "iconst_1", "iconst_2", "iconst_3", "iconst_4", "iconst_5", "lconst_0", "lconst_1", "fconst_0", "fconst_1", "fconst_2",
    "dconst_0", "dconst_1", "bipush", "sipush", "ldc", "ldc_w", "ldc2_w", "iload", "lload", "fload", "dload", "aload", "iload_0", "iload_1", "iload_2", "iload_3",
    "lload_0", "lload_1", "lload_2", "lload_3", "fload_0", "fload_1", "fload_2", "fload_3", "dload_0", "dload_1", "dload_2", "dload_3", "aload_0", "aload_1",
    "aload_2", "aload_3", "iaload", "laload", "faload", "daload", "aaload", "baload", "caload", "saload", "istore", "lstore", "fstore", "dstore", "astore",
    "istore_0", "istore_1", "istore_2", "istore_3", "lstore_0", "lstore_1", "lstore_2", "lstore_3", "fstore_0", "fstore_1", "fstore_2", "fstore_3", "dstore_0",
    "dstore_1", "dstore_2", "dstore_3", "astore_0", "astore_1", "astore_2", "astore_3", "iastore", "lastore", "fastore", "dastore", "aastore", "bastore",
    "castore", "sastore", "pop", "pop2", "dup", "dup_x1", "dup_x2", "dup2", "dup2_x1", "dup2_x2", "swap", "iadd", "ladd", "fadd", "dadd", "isub", "lsub",
    "fsub", "dsub", "imul", "lmul", "fmul", "dmul", "idiv", "ldiv", "fdiv", "ddiv", "irem", "lrem", "frem", "drem", "ineg", "lneg", "fneg", "dneg", "ishl",
    "lshl", "ishr", "lshr", "iushr", "lushr", "iand", "land", "ior", "lor", "ixor", "lxor", "iinc", "i2l", "i2f", "i2d", "l2i", "l2f", "l2d", "f2i", "f2l",
    "f2d", "d2i", "d2l", "d2f", "i2b", "i2c", "i2s", "lcmp", "fcmpl", "fcmpg", "dcmpl", "dcmpg", "ifeq", "ifne", "iflt", "ifge", "ifgt", "ifle", "if_icmpeq",
    "if_icmpne", "if_icmplt", "if_icmpge", "if_icmpgt", "if_icmple", "if_acmpeq", "if_acmpne", "goto", "jsr", "ret", "tableswitch", "lookupswitch", "ireturn",
    "lreturn", "freturn", "dreturn", "areturn", "return", "getstatic", "putstatic", "getfield", "putfield", "invokevirtual", "invokespecial", "invokestatic",
    "invokeinterface", "invokedynamic", "new", "newarray", "anewarray", "arraylength", "athrow", "checkcast", "instanceof", "monitorenter", "monitorexit",
    "wide", "multianewarray", "ifnull", "ifnonnull", "goto_w", "jsr_w",
];

/// One decoded instruction.
#[derive(Debug, Clone, PartialEq)]
struct Ins {
    at: usize,
    op: u8,
    /// The operand as numbers (local index, constant, pool index, branch target).
    a: i64,
    b: i64,
    /// tableswitch / lookupswitch targets.
    targets: Vec<(i64, usize)>,
    default: usize,
    len: usize,
}

fn s2(code: &[u8], i: usize) -> Option<i16> {
    Some(i16::from_be_bytes([*code.get(i)?, *code.get(i + 1)?]))
}
fn u2(code: &[u8], i: usize) -> Option<u16> {
    Some(u16::from_be_bytes([*code.get(i)?, *code.get(i + 1)?]))
}
fn s4(code: &[u8], i: usize) -> Option<i32> {
    Some(i32::from_be_bytes([*code.get(i)?, *code.get(i + 1)?, *code.get(i + 2)?, *code.get(i + 3)?]))
}

/// Decodes the instruction at `at`.
fn decode(code: &[u8], at: usize) -> Option<Ins> {
    let op = *code.get(at)?;
    let mut ins = Ins { at, op, a: 0, b: 0, targets: Vec::new(), default: 0, len: 1 };
    let branch = |off: i64| -> Option<usize> { usize::try_from(at as i64 + off).ok() };
    match op {
        0x10 => (ins.a, ins.len) = (*code.get(at + 1)? as i8 as i64, 2),
        0x11 => (ins.a, ins.len) = (s2(code, at + 1)? as i64, 3),
        0x12 => (ins.a, ins.len) = (*code.get(at + 1)? as i64, 2),
        0x13 | 0x14 | 0xb2..=0xb8 | 0xbb | 0xbd | 0xc0 | 0xc1 => (ins.a, ins.len) = (u2(code, at + 1)? as i64, 3),
        0x15..=0x19 | 0x36..=0x3a | 0xa9 => (ins.a, ins.len) = (*code.get(at + 1)? as i64, 2),
        0xbc => (ins.a, ins.len) = (*code.get(at + 1)? as i64, 2),
        0x84 => (ins.a, ins.b, ins.len) = (*code.get(at + 1)? as i64, *code.get(at + 2)? as i8 as i64, 3),
        0x99..=0xa8 | 0xc6 | 0xc7 => (ins.a, ins.len) = (branch(s2(code, at + 1)? as i64)? as i64, 3),
        0xc8 | 0xc9 => (ins.a, ins.len) = (branch(s4(code, at + 1)? as i64)? as i64, 5),
        0xb9 | 0xba => (ins.a, ins.len) = (u2(code, at + 1)? as i64, 5),
        0xc5 => (ins.a, ins.b, ins.len) = (u2(code, at + 1)? as i64, *code.get(at + 3)? as i64, 4),
        0xc4 => {
            let inner = *code.get(at + 1)?;
            ins.op = inner;
            ins.a = u2(code, at + 2)? as i64;
            if inner == 0x84 {
                ins.b = s2(code, at + 4)? as i64;
                ins.len = 6;
            } else {
                ins.len = 4;
            }
        }
        0xaa | 0xab => {
            let mut p = (at + 4) & !3;
            ins.default = branch(s4(code, p)? as i64)?;
            if op == 0xaa {
                let lo = s4(code, p + 4)? as i64;
                let hi = s4(code, p + 8)? as i64;
                if hi < lo || hi - lo > 4096 {
                    return None;
                }
                p += 12;
                for k in 0..=(hi - lo) {
                    ins.targets.push((lo + k, branch(s4(code, p)? as i64)?));
                    p += 4;
                }
            } else {
                let n = s4(code, p + 4)?;
                if !(0..=4096).contains(&n) {
                    return None;
                }
                p += 8;
                for _ in 0..n {
                    ins.targets.push((s4(code, p)? as i64, branch(s4(code, p + 4)? as i64)?));
                    p += 8;
                }
            }
            ins.len = p - at;
        }
        0xca.. => return None,
        _ => {}
    }
    Some(ins)
}

fn readable(ins: &Ins, pool: &Pool) -> String {
    let name = NAMES.get(ins.op as usize).copied().unwrap_or("?");
    let operand = match ins.op {
        0x12..=0x14 | 0xb2..=0xbb | 0xbd | 0xc0 | 0xc1 | 0xc5 => format!(" {}", pool.text(ins.a as u16)),
        0x10 | 0x11 | 0x15..=0x19 | 0x36..=0x3a | 0xa9 | 0xbc => format!(" {}", ins.a),
        0x84 => format!(" {} {}", ins.a, ins.b),
        0x99..=0xa8 | 0xc6..=0xc9 => format!(" → {:04}", ins.a),
        0xaa | 0xab => format!(" {} cases, default → {:04}", ins.targets.len(), ins.default),
        _ => String::new(),
    };
    format!("{:04} {name}{operand}", ins.at)
}

/// Every instruction of a method, in order; stops at the first one that can't be read.
fn instructions(code: &[u8]) -> Vec<Ins> {
    let mut out = Vec::new();
    let mut at = 0;
    while at < code.len() && out.len() < 100_000 {
        let Some(ins) = decode(code, at) else { break };
        at += ins.len.max(1);
        out.push(ins);
    }
    out
}

// ---------- The interpreter ----------

#[derive(Debug, Clone, PartialEq)]
enum V {
    Unknown,
    Null,
    Int(i64),
    Str(String),
    /// An array on the heap.
    Arr(usize),
    /// A StringBuilder on the heap.
    Sb(usize),
    /// A new object not built yet (`new` before `<init>`), by class name.
    New(String),
    Decoder,
}

struct Heap {
    arrays: Vec<Vec<i64>>,
    builders: Vec<String>,
}

struct Run<'c> {
    class: &'c Class,
    steps: usize,
    built: Vec<String>,
}

impl Run<'_> {
    fn keep(&mut self, s: &str) {
        if self.built.len() < MAX_BUILT && printable(s) && !self.built.iter().any(|b| b == s) {
            self.built.push(clip(s, 300));
        }
    }

    /// Runs `m` with `args`; what it returns (when it returns a value it knows).
    fn method(&mut self, m: &Method, args: Vec<V>, depth: u8) -> Option<V> {
        let pool = &self.class.pool;
        let code = &m.code;
        if code.is_empty() {
            return None;
        }
        let mut heap = Heap { arrays: Vec::new(), builders: Vec::new() };
        let mut locals = vec![V::Unknown; m.max_locals.clamp(args.len(), 256)];
        for (i, a) in args.into_iter().enumerate() {
            if i < locals.len() {
                locals[i] = a;
            }
        }
        let mut stack: Vec<V> = Vec::new();
        let mut pc = 0usize;
        let mut steps = 0usize;
        loop {
            steps += 1;
            self.steps += 1;
            if steps > MAX_STEPS || self.steps > MAX_CLASS_STEPS || stack.len() > 512 {
                return None;
            }
            let ins = decode(code, pc)?;
            let next = pc + ins.len;
            let pop = |s: &mut Vec<V>| s.pop().unwrap_or(V::Unknown);
            let int = |v: V| if let V::Int(i) = v { Some(i) } else { None };
            match ins.op {
                0x00 => {}
                0x01 => stack.push(V::Null),
                0x02..=0x08 => stack.push(V::Int(ins.op as i64 - 3)),
                0x10 | 0x11 => stack.push(V::Int(ins.a)),
                0x12 | 0x13 => stack.push(match pool.get(ins.a as u16) {
                    Cp::Int(v) => V::Int(*v as i64),
                    Cp::Str(s) => V::Str(pool.utf8(*s).to_string()),
                    _ => V::Unknown,
                }),
                0x15 | 0x19 => stack.push(locals.get(ins.a as usize).cloned().unwrap_or(V::Unknown)),
                0x1a..=0x1d => stack.push(locals.get((ins.op - 0x1a) as usize).cloned().unwrap_or(V::Unknown)),
                0x2a..=0x2d => stack.push(locals.get((ins.op - 0x2a) as usize).cloned().unwrap_or(V::Unknown)),
                0x36 | 0x3a => {
                    let v = pop(&mut stack);
                    *locals.get_mut(ins.a as usize)? = v;
                }
                0x3b..=0x3e => {
                    let v = pop(&mut stack);
                    *locals.get_mut((ins.op - 0x3b) as usize)? = v;
                }
                0x4b..=0x4e => {
                    let v = pop(&mut stack);
                    *locals.get_mut((ins.op - 0x4b) as usize)? = v;
                }
                // iaload, baload, caload, saload
                0x2e | 0x33 | 0x34 | 0x35 => {
                    let i = int(pop(&mut stack))?;
                    let V::Arr(a) = pop(&mut stack) else { return None };
                    let v = *heap.arrays.get(a)?.get(usize::try_from(i).ok()?)?;
                    stack.push(V::Int(v));
                }
                // iastore, bastore, castore, sastore
                0x4f | 0x54 | 0x55 | 0x56 => {
                    let v = int(pop(&mut stack))?;
                    let i = int(pop(&mut stack))?;
                    let V::Arr(a) = pop(&mut stack) else { return None };
                    let v = match ins.op {
                        0x54 => v as i8 as i64,
                        0x55 => v as u16 as i64,
                        0x56 => v as i16 as i64,
                        _ => v as i32 as i64,
                    };
                    *heap.arrays.get_mut(a)?.get_mut(usize::try_from(i).ok()?)? = v;
                }
                0x57 => {
                    pop(&mut stack);
                }
                0x59 => {
                    let v = stack.last().cloned().unwrap_or(V::Unknown);
                    stack.push(v);
                }
                0x5a => {
                    let a = pop(&mut stack);
                    let b = pop(&mut stack);
                    stack.extend([a.clone(), b, a]);
                }
                0x5c => {
                    // dup2 on two one-slot values.
                    let a = pop(&mut stack);
                    let b = pop(&mut stack);
                    stack.extend([b.clone(), a.clone(), b, a]);
                }
                0x5f => {
                    let a = pop(&mut stack);
                    let b = pop(&mut stack);
                    stack.extend([a, b]);
                }
                0x60 | 0x64 | 0x68 | 0x6c | 0x70 | 0x78 | 0x7a | 0x7c | 0x7e | 0x80 | 0x82 => {
                    let b = int(pop(&mut stack))? as i32;
                    let a = int(pop(&mut stack))? as i32;
                    let v = match ins.op {
                        0x60 => a.wrapping_add(b),
                        0x64 => a.wrapping_sub(b),
                        0x68 => a.wrapping_mul(b),
                        0x6c => a.checked_div(b)?,
                        0x70 => a.checked_rem(b)?,
                        0x78 => a.wrapping_shl(b as u32 & 31),
                        0x7a => a.wrapping_shr(b as u32 & 31),
                        0x7c => ((a as u32) >> (b as u32 & 31)) as i32,
                        0x7e => a & b,
                        0x80 => a | b,
                        _ => a ^ b,
                    };
                    stack.push(V::Int(v as i64));
                }
                0x74 => {
                    let a = int(pop(&mut stack))? as i32;
                    stack.push(V::Int(a.wrapping_neg() as i64));
                }
                0x84 => {
                    let l = locals.get_mut(ins.a as usize)?;
                    let V::Int(v) = l else { return None };
                    *l = V::Int((*v as i32).wrapping_add(ins.b as i32) as i64);
                }
                0x91 => {
                    let a = int(pop(&mut stack))?;
                    stack.push(V::Int(a as i8 as i64));
                }
                0x92 => {
                    let a = int(pop(&mut stack))?;
                    stack.push(V::Int(a as u16 as i64));
                }
                0x93 => {
                    let a = int(pop(&mut stack))?;
                    stack.push(V::Int(a as i16 as i64));
                }
                0x99..=0x9e => {
                    let a = int(pop(&mut stack))?;
                    let go = match ins.op {
                        0x99 => a == 0,
                        0x9a => a != 0,
                        0x9b => a < 0,
                        0x9c => a >= 0,
                        0x9d => a > 0,
                        _ => a <= 0,
                    };
                    pc = if go { ins.a as usize } else { next };
                    continue;
                }
                0x9f..=0xa4 => {
                    let b = int(pop(&mut stack))?;
                    let a = int(pop(&mut stack))?;
                    let go = match ins.op {
                        0x9f => a == b,
                        0xa0 => a != b,
                        0xa1 => a < b,
                        0xa2 => a >= b,
                        0xa3 => a > b,
                        _ => a <= b,
                    };
                    pc = if go { ins.a as usize } else { next };
                    continue;
                }
                0xa7 | 0xc8 => {
                    pc = ins.a as usize;
                    continue;
                }
                0xb0 => return Some(pop(&mut stack)),
                0xac => return Some(pop(&mut stack)),
                0xb1 => return None,
                0x09 | 0x0a => stack.push(V::Int(ins.op as i64 - 9)),
                0x14 => stack.push(match pool.get(ins.a as u16) {
                    Cp::Long(v) => V::Int(*v),
                    _ => V::Unknown,
                }),
                // Fields aren't followed: reads are unknown, writes just take their values.
                0xb2 => stack.push(V::Unknown),
                0xb3 => {
                    pop(&mut stack);
                }
                0xb4 => {
                    pop(&mut stack);
                    stack.push(V::Unknown);
                }
                0xb5 => {
                    pop(&mut stack);
                    pop(&mut stack);
                }
                0x32 => {
                    pop(&mut stack);
                    pop(&mut stack);
                    stack.push(V::Unknown);
                }
                0x53 => {
                    pop(&mut stack);
                    pop(&mut stack);
                    pop(&mut stack);
                }
                0xbd => {
                    pop(&mut stack);
                    stack.push(V::Unknown);
                }
                0xc6 | 0xc7 => {
                    let go = match pop(&mut stack) {
                        V::Null => ins.op == 0xc6,
                        V::Unknown => return None,
                        _ => ins.op == 0xc7,
                    };
                    pc = if go { ins.a as usize } else { next };
                    continue;
                }
                // String concatenation and lambdas: their result isn't followed.
                0xba => {
                    let (_, _, desc) = pool.member(ins.a as u16);
                    for _ in 0..arg_count(desc) {
                        pop(&mut stack);
                    }
                    if !desc.ends_with(")V") {
                        stack.push(V::Unknown);
                    }
                }
                0xbc => {
                    let n = int(pop(&mut stack))?;
                    if !(0..=65_536).contains(&n) {
                        return None;
                    }
                    heap.arrays.push(vec![0; n as usize]);
                    stack.push(V::Arr(heap.arrays.len() - 1));
                }
                0xbe => {
                    let V::Arr(a) = pop(&mut stack) else { return None };
                    stack.push(V::Int(heap.arrays.get(a)?.len() as i64));
                }
                0xbb => stack.push(V::New(pool.class(ins.a as u16).to_string())),
                0xc0 => {}
                0xb6..=0xb9 => {
                    let (owner, name, desc) = pool.member(ins.a as u16);
                    let argc = arg_count(desc);
                    let mut args: Vec<V> = (0..argc).map(|_| pop(&mut stack)).collect();
                    args.reverse();
                    let this = if ins.op == 0xb8 { None } else { Some(pop(&mut stack)) };
                    let returns = !desc.ends_with(")V");
                    let out = self.call(&mut heap, owner, name, desc, this.clone(), &args, depth);
                    // A constructor builds what `new` (and its dup) left on the stack.
                    if name == "<init>" {
                        if let (Some(V::New(_)), Some(built)) = (&this, out) {
                            for v in stack.iter_mut() {
                                if *v == V::New(owner.to_string()) {
                                    *v = built.clone();
                                }
                            }
                        }
                    } else if returns {
                        stack.push(out.unwrap_or(V::Unknown));
                    }
                }
                _ => return None,
            }
            pc = next;
        }
    }

    /// A call the interpreter knows; None when it doesn't (the result is unknown).
    #[allow(clippy::too_many_arguments)]
    fn call(&mut self, heap: &mut Heap, owner: &str, name: &str, desc: &str, this: Option<V>, args: &[V], depth: u8) -> Option<V> {
        let text_of = |heap: &Heap, v: &V| -> Option<String> {
            match v {
                V::Str(s) => Some(s.clone()),
                V::Sb(b) => heap.builders.get(*b).cloned(),
                _ => None,
            }
        };
        match (owner, name) {
            ("java/lang/StringBuilder" | "java/lang/StringBuffer", "<init>") => {
                let start = args.first().and_then(|a| text_of(heap, a)).unwrap_or_default();
                heap.builders.push(start);
                Some(V::Sb(heap.builders.len() - 1))
            }
            ("java/lang/StringBuilder" | "java/lang/StringBuffer", "append") => {
                let V::Sb(b) = this? else { return None };
                let piece = match (args.first()?, desc) {
                    (V::Int(c), d) if d.starts_with("(C)") => char::from_u32(*c as u32 & 0xFFFF).map(String::from)?,
                    (V::Int(i), _) => i.to_string(),
                    (v, _) => text_of(heap, v)?,
                };
                heap.builders.get_mut(b)?.push_str(&piece);
                Some(V::Sb(b))
            }
            ("java/lang/StringBuilder" | "java/lang/StringBuffer", "reverse") => {
                let V::Sb(b) = this? else { return None };
                let r: String = heap.builders.get(b)?.chars().rev().collect();
                heap.builders[b] = r;
                Some(V::Sb(b))
            }
            ("java/lang/StringBuilder" | "java/lang/StringBuffer", "toString") => {
                let V::Sb(b) = this? else { return None };
                let s = heap.builders.get(b)?.clone();
                self.keep(&s);
                Some(V::Str(s))
            }
            ("java/lang/String", "<init>") => {
                let V::Arr(a) = args.first()? else { return None };
                let arr = heap.arrays.get(*a)?;
                let s = if desc.starts_with("([C") {
                    String::from_utf16_lossy(&arr.iter().map(|c| *c as u16).collect::<Vec<_>>())
                } else {
                    String::from_utf8_lossy(&arr.iter().map(|c| *c as u8).collect::<Vec<_>>()).into_owned()
                };
                self.keep(&s);
                Some(V::Str(s))
            }
            ("java/lang/String", "valueOf" | "copyValueOf") if desc.starts_with("([C") => {
                let V::Arr(a) = args.first()? else { return None };
                let s = String::from_utf16_lossy(&heap.arrays.get(*a)?.iter().map(|c| *c as u16).collect::<Vec<_>>());
                self.keep(&s);
                Some(V::Str(s))
            }
            ("java/lang/String", "toCharArray") => {
                let V::Str(s) = this? else { return None };
                heap.arrays.push(s.encode_utf16().map(|c| c as i64).collect());
                Some(V::Arr(heap.arrays.len() - 1))
            }
            ("java/lang/String", "getBytes") => {
                let V::Str(s) = this? else { return None };
                heap.arrays.push(s.bytes().map(|b| b as i8 as i64).collect());
                Some(V::Arr(heap.arrays.len() - 1))
            }
            ("java/lang/String", "charAt") => {
                let V::Str(s) = this? else { return None };
                let V::Int(i) = args.first()? else { return None };
                s.encode_utf16().nth(usize::try_from(*i).ok()?).map(|c| V::Int(c as i64))
            }
            ("java/lang/String", "length") => {
                let V::Str(s) = this? else { return None };
                Some(V::Int(s.encode_utf16().count() as i64))
            }
            ("java/lang/String", "intern" | "trim" | "toString") => this,
            ("java/util/Base64", "getDecoder" | "getMimeDecoder" | "getUrlDecoder") => Some(V::Decoder),
            ("java/util/Base64$Decoder", "decode") => {
                let text = match args.first()? {
                    V::Str(s) => s.clone(),
                    V::Arr(a) => heap.arrays.get(*a)?.iter().map(|b| *b as u8 as char).collect(),
                    _ => return None,
                };
                let bytes = base64_decode(&text)?;
                if let Ok(s) = std::str::from_utf8(&bytes) {
                    self.keep(s);
                }
                heap.arrays.push(bytes.into_iter().map(|b| b as i8 as i64).collect());
                Some(V::Arr(heap.arrays.len() - 1))
            }
            // A helper of this class called with values the interpreter knows: run it too.
            (o, n) if o == self.class.name && depth < 3 && args.iter().all(|a| !matches!(a, V::Unknown)) => {
                let class = self.class;
                let m = class.methods.iter().find(|m| m.name == n && m.desc == desc)?;
                // Arrays and builders are this frame's; only plain values go across.
                if args.iter().any(|a| matches!(a, V::Arr(_) | V::Sb(_))) {
                    return None;
                }
                let out = self.method(m, slots(m, this, args.to_vec()), depth + 1)?;
                if let V::Str(s) = &out {
                    self.keep(s);
                }
                matches!(out, V::Str(_) | V::Int(_)).then_some(out)
            }
            _ => None,
        }
    }
}

/// How many argument values a method descriptor takes ("(ILjava/lang/String;[B)V" → 3).
pub fn arg_count(desc: &str) -> usize {
    let Some(inner) = desc.strip_prefix('(').and_then(|d| d.split(')').next()) else { return 0 };
    let b = inner.as_bytes();
    let (mut i, mut n) = (0, 0);
    while i < b.len() {
        while i < b.len() && b[i] == b'[' {
            i += 1;
        }
        if i < b.len() && b[i] == b'L' {
            while i < b.len() && b[i] != b';' {
                i += 1;
            }
        }
        i += 1;
        n += 1;
    }
    n
}

/// Mostly printable text worth keeping (4 or more characters).
pub fn printable(s: &str) -> bool {
    let n = s.chars().count();
    n >= 4 && s.chars().filter(|c| !c.is_control() || *c == '\n' || *c == '\t').count() * 10 >= n * 9
}

/// Standard or URL-safe Base64, padding optional; None when it isn't Base64.
pub fn base64_decode(s: &str) -> Option<Vec<u8>> {
    let s = s.trim().trim_end_matches('=');
    let mut out = Vec::with_capacity(s.len() * 3 / 4);
    let (mut acc, mut bits) = (0u32, 0u32);
    for c in s.bytes() {
        let v = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            b'\r' | b'\n' => continue,
            _ => return None,
        } as u32;
        acc = (acc << 6) | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
        }
    }
    Some(out)
}

/// A constant that looks like Base64 of text: decoded, else None.
pub fn base64_text(s: &str) -> Option<String> {
    if s.len() < 16 || s.contains(' ') {
        return None;
    }
    let bytes = base64_decode(s)?;
    let text = String::from_utf8(bytes).ok()?;
    printable(&text).then_some(text)
}

/// Reads a class file: each method's calls, constants, built text and instructions. None when it isn't one.
pub fn analyze(bytes: &[u8]) -> Option<ClassInfo> {
    analyze_with(bytes, true)
}

/// [`analyze`] without each method's readable instructions (`code` stays empty): the scanner's first look at every
/// class. Writing every instruction out as text is most of the work, and it's only shown for the rare flagged method.
pub fn analyze_fast(bytes: &[u8]) -> Option<ClassInfo> {
    analyze_with(bytes, false)
}

fn analyze_with(bytes: &[u8], with_code: bool) -> Option<ClassInfo> {
    let class = parse(bytes)?;
    let mut run = Run { class: &class, steps: 0, built: Vec::new() };
    let mut methods = Vec::new();
    for m in &class.methods {
        let list = instructions(&m.code);
        let mut info = MethodInfo { name: format!("{}{}", m.name, m.desc), ..Default::default() };
        for ins in &list {
            match ins.op {
                0xb6..=0xb9 => {
                    let (owner, name, desc) = class.pool.member(ins.a as u16);
                    if let Some((_, _, cap)) = CALLS.iter().find(|(o, n, _)| *o == owner && (n.is_empty() || *n == name)) {
                        info.caps |= cap;
                        let call = format!("{owner}.{name}{desc}");
                        if !info.calls.contains(&call) {
                            info.calls.push(call);
                        }
                    }
                }
                0x12 | 0x13 => {
                    if let Cp::Str(s) = class.pool.get(ins.a as u16) {
                        let s = class.pool.utf8(*s);
                        if !s.is_empty() && info.consts.len() < 256 {
                            info.consts.push(s.to_string());
                        }
                        if let Some(t) = base64_text(s) {
                            info.built.push(clip(&t, 300));
                        }
                    }
                }
                _ => {}
            }
        }
        if !with_code {
        } else if list.len() <= MAX_CODE_LINES {
            info.code = list.iter().map(|i| readable(i, &class.pool)).collect();
        } else {
            info.code = list.iter().take(MAX_CODE_LINES).map(|i| readable(i, &class.pool)).collect();
            info.code.push("…".into());
        }
        // Run it on unknown arguments: what it builds from constants alone.
        run.built.clear();
        let args = slots(m, None, (0..arg_count(&m.desc)).map(|_| V::Unknown).collect());
        let _ = run.method(m, args, 0);
        for b in run.built.drain(..) {
            if !info.built.contains(&b) {
                info.built.push(b);
            }
        }
        methods.push(info);
    }
    Some(ClassInfo { name: class.name.clone(), methods })
}

fn is_static(m: &Method) -> bool {
    m.access & 0x0008 != 0
}

/// Whether each argument of a descriptor takes two local slots (long, double).
fn wide_args(desc: &str) -> Vec<bool> {
    let Some(inner) = desc.strip_prefix('(').and_then(|d| d.split(')').next()) else { return Vec::new() };
    let b = inner.as_bytes();
    let (mut i, mut out) = (0, Vec::new());
    while i < b.len() {
        let array = b[i] == b'[';
        while i < b.len() && b[i] == b'[' {
            i += 1;
        }
        let wide = !array && i < b.len() && (b[i] == b'J' || b[i] == b'D');
        if i < b.len() && b[i] == b'L' {
            while i < b.len() && b[i] != b';' {
                i += 1;
            }
        }
        i += 1;
        out.push(wide);
    }
    out
}

/// Arguments laid out in local slots: `this` first (unless static), a long or double taking two.
fn slots(m: &Method, this: Option<V>, args: Vec<V>) -> Vec<V> {
    let mut out = Vec::new();
    if !is_static(m) {
        out.push(this.unwrap_or(V::Unknown));
    }
    for (v, wide) in args.into_iter().zip(wide_args(&m.desc).into_iter().chain(std::iter::repeat(false))) {
        out.push(v);
        if wide {
            out.push(V::Unknown);
        }
    }
    out
}

/// The instructions of `info` around its calls that matter: a window of lines before and after each one.
pub fn code_around(info: &MethodInfo, wanted: &[&str], max: usize) -> Vec<String> {
    if info.code.len() <= max {
        return info.code.clone();
    }
    let hits: Vec<usize> = info.code.iter().enumerate().filter(|(_, l)| wanted.iter().any(|w| l.contains(w))).map(|(i, _)| i).collect();
    let mut keep = vec![false; info.code.len()];
    for h in hits {
        for k in h.saturating_sub(12)..(h + 4).min(info.code.len()) {
            keep[k] = true;
        }
    }
    let mut out = Vec::new();
    let mut gap = false;
    for (i, l) in info.code.iter().enumerate() {
        if keep[i] {
            out.push(l.clone());
            gap = false;
        } else if !gap {
            out.push("…".into());
            gap = true;
        }
        if out.len() >= max {
            break;
        }
    }
    out
}

/// Methods by name, for tests.
#[allow(dead_code)]
pub fn by_name(info: &ClassInfo) -> HashMap<String, &MethodInfo> {
    info.methods.iter().map(|m| (m.name.clone(), m)).collect()
}

#[cfg(test)]
pub mod tests;
