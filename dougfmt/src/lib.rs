pub fn format(source: &str) -> String {
	let mut out = String::new();
	let mut depth = 0usize;
	let mut comment = false;

	for raw in source.lines() {
		let line = raw.trim();

		if line.is_empty() {
			out.push('\n');
			continue;
		}

		let (dedent, indent, ends_comment) = scan(line, comment);
		depth = depth.saturating_sub(dedent);

		use std::fmt::Write;
		let _ = writeln!(out, "{}{}", "\t".repeat(depth), line);

		depth += indent;
		comment = ends_comment;
	}

	if out.ends_with('\n') && !source.ends_with('\n') {
		out.pop();
	}
	out
}

fn scan(line: &str, starts_in_comment: bool) -> (usize, usize, bool) {
	let mut dedent = 0usize;
	let mut net = 0isize;
	let mut opened = false;
	let mut in_string = false;
	let mut in_comment = starts_in_comment;
	let b = line.as_bytes();
	let mut i = 0;

	while i < b.len() {
		let c = b[i];
		if in_string {
			if c == b'\\' {
				i += 2;
				continue;
			}
			if c == b'"' {
				in_string = false;
			}
			i += 1;
			continue;
		}
		if in_comment {
			if c == b':' && i + 1 < b.len() && b[i + 1] == b'D' {
				in_comment = false;
				i += 2;
				continue;
			}
			i += 1;
			continue;
		}
		match c {
			b'"' => in_string = true,
			b'D' if i + 1 < b.len() && b[i + 1] == b':' => {
				in_comment = true;
				i += 2;
				continue;
			}
			b'[' => {
				opened = true;
				net += 1;
			}
			b']' if !opened && net == 0 => dedent += 1,
			b']' => net -= 1,
			_ => {}
		}
		i += 1;
	}

	(dedent, net.max(0) as usize, in_comment)
}
