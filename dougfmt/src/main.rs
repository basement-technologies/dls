use clap::Parser;
use std::fs;
use std::path::PathBuf;
use std::process;

#[derive(Parser)]
#[command(name = "dougfmt")]
struct Cli {
	patterns: Vec<String>,
	#[arg(long, short = 'w')]
	write: bool,
}

fn main() {
	let cli = Cli::parse();

	if cli.patterns.is_empty() {
		eprintln!("dougfmt: no input files");
		process::exit(1);
	}

	let files = expand_patterns(&cli.patterns);

	if files.is_empty() {
		eprintln!("dougfmt: no files matched");
		process::exit(1);
	}

	for path in &files {
		if cli.write {
			format_file(path);
		} else {
			let source = match fs::read_to_string(path) {
				Ok(s) => s,
				Err(e) => {
					eprintln!("dougfmt: couldn't read '{}': {e}", path.display());
					continue;
				}
			};
			print!("{}", dougfmt::format(&source));
		}
	}
}

fn format_file(path: &PathBuf) {
	let source = match fs::read_to_string(path) {
		Ok(s) => s,
		Err(e) => {
			eprintln!("dougfmt: couldn't read '{}': {e}", path.display());
			return;
		}
	};
	let formatted = dougfmt::format(&source);
	if let Err(e) = fs::write(path, &formatted) {
		eprintln!("dougfmt: couldn't write '{}': {e}", path.display());
	}
}

fn expand_patterns(patterns: &[String]) -> Vec<PathBuf> {
	let mut files: Vec<PathBuf> = Vec::new();
	for pat in patterns {
		let wildcard = pat.contains('*') || pat.contains('?') || pat.contains('[');
		if wildcard {
			for entry in glob::glob(pat).unwrap_or_else(|e| {
				eprintln!("dougfmt: invalid glob '{}': {e}", pat);
				process::exit(1);
			}) {
				match entry {
					Ok(p) if p.is_dir() => files.extend(walk_dir(&p)),
					Ok(p) if p.is_file() && p.extension().is_some_and(|e| e == "doug") => files.push(p),
					Ok(_) => {}
					Err(e) => eprintln!("dougfmt: skipping entry: {e}"),
				}
			}
		} else {
			let path = PathBuf::from(pat);
			if let Ok(md) = path.metadata() {
				if md.is_dir() {
					files.extend(walk_dir(&path));
				} else if md.is_file() && path.extension().is_some_and(|e| e == "doug") {
					files.push(path);
				}
			} else if path.extension().is_some_and(|e| e == "doug") {
				files.push(path);
			} else {
				eprintln!("dougfmt: '{}' does not match any files", pat);
			}
		}
	}
	files
}

fn walk_dir(dir: &PathBuf) -> Vec<PathBuf> {
	let mut files = Vec::new();
	let Ok(reader) = fs::read_dir(dir) else {
		return files;
	};
	for entry in reader {
		let Ok(entry) = entry else { continue };
		let path = entry.path();
		if path.is_dir() {
			files.extend(walk_dir(&path));
		} else if path.extension().is_some_and(|e| e == "doug") {
			files.push(path);
		}
	}
	files
}
