import * as vscode from "vscode";
import { execFile } from "child_process";
import * as path from "path";
import * as fs from "fs";
import * as os from "os";
import * as https from "https";

const REPO = "basement-technologies/dls";
const BIN_NAME = process.platform === "win32" ? "dougfmt.exe" : "dougfmt";

let formatterPath: string | null = null;

export async function activate(context: vscode.ExtensionContext) {
	const configured = vscode.workspace.getConfiguration("douglang").get<string>("formatterPath");
	if (configured) {
		formatterPath = configured;
	} else {
		formatterPath = await findOrDownload(context);
	}

	context.subscriptions.push(
		vscode.languages.registerDocumentFormattingEditProvider(
			{ language: "douglang", scheme: "file" },
			new DougFormattingProvider()
		)
	);
}

async function findOrDownload(context: vscode.ExtensionContext): Promise<string | null> {
	const cached = path.join(context.globalStorageUri.fsPath, BIN_NAME);

	if (fs.existsSync(cached)) return cached;

	const onPath = await checkPath(BIN_NAME);
	if (onPath) return BIN_NAME;

	return downloadRelease(cached);
}

function checkPath(name: string): Promise<boolean> {
	return new Promise(resolve => {
		execFile(name, ["--help"], { timeout: 5000 }, err => resolve(!err));
	});
}

async function downloadRelease(dest: string): Promise<string | null> {
	const target = getReleaseAsset();

	const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
	item.text = "$(sync~spin) Downloading dougfmt...";
	item.show();

	try {
		const url = `https://github.com/${REPO}/releases/latest/download/${target}`;
		fs.mkdirSync(path.dirname(dest), { recursive: true });
		await download(url, dest);
		fs.chmodSync(dest, 0o755);
		return dest;
	} catch (e: any) {
		vscode.window.showErrorMessage(
			`Failed to download dougfmt: ${e.message}. Install Rust and run cargo build in dls/dougfmt/.`
		);
		return null;
	} finally {
		item.hide();
		item.dispose();
	}
}

function getReleaseAsset(): string {
	const m = (process.arch === "arm64" ? "aarch64" : "x86_64");
	const plat = process.platform;
	if (plat === "win32") return `dougfmt-${m}-pc-windows-msvc.exe`;
	if (plat === "linux") return `dougfmt-${m}-unknown-linux-gnu`;
	if (plat === "darwin") return `dougfmt-${m}-apple-darwin`;
	throw new Error(`unsupported platform: ${plat}`);
}

function download(url: string, dest: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const file = fs.createWriteStream(dest);
		const get = (u: string) => {
			https.get(u, res => {
				if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
					get(res.headers.location);
				} else if (res.statusCode !== 200) {
					reject(new Error(`HTTP ${res.statusCode}`));
				} else {
					res.pipe(file);
					file.on("finish", () => { file.close(); resolve(); });
				}
			}).on("error", reject);
		};
		get(url);
	});
}

class DougFormattingProvider implements vscode.DocumentFormattingEditProvider {
	async provideDocumentFormattingEdits(
		document: vscode.TextDocument,
		_options: vscode.FormattingOptions,
		_token: vscode.CancellationToken
	): Promise<vscode.TextEdit[]> {
		if (!formatterPath) {
			vscode.window.showErrorMessage("dougfmt not available.");
			return [];
		}

		const tmp = path.join(os.tmpdir(), `dougfmt-${Date.now()}.doug`);
		fs.writeFileSync(tmp, document.getText());

		try {
			const { stdout } = await execFileAsync(formatterPath, [tmp]);
			const range = new vscode.Range(
				document.positionAt(0),
				document.positionAt(document.getText().length)
			);
			return [vscode.TextEdit.replace(range, stdout)];
		} catch (e: any) {
			vscode.window.showErrorMessage(`dougfmt failed: ${e.stderr || e.message}`);
			return [];
		} finally {
			try { fs.unlinkSync(tmp); } catch {}
		}
	}
}

function execFileAsync(cmd: string, args: string[]): Promise<{ stdout: string; stderr: string }> {
	return new Promise((resolve, reject) => {
		execFile(cmd, args, { timeout: 10000 }, (err, stdout, stderr) => {
			err ? reject(Object.assign(err, { stderr })) : resolve({ stdout, stderr });
		});
	});
}

export function deactivate() {}
