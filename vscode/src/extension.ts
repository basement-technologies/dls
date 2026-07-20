import * as vscode from "vscode";
import { execFile } from "child_process";
import * as path from "path";
import * as fs from "fs";
import * as os from "os";
import * as https from "https";
import * as crypto from "crypto";

const REPO = "basement-technologies/dls";
const BIN_NAME = process.platform === "win32" ? "dougfmt.exe" : "dougfmt";

let formatterPath: string | null = null;
let extensionContext: vscode.ExtensionContext;
let resolvingFormatter: Promise<string | null> | null = null;

export async function activate(context: vscode.ExtensionContext) {
	extensionContext = context;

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

async function ensureFormatterPath(): Promise<string | null> {
	if (formatterPath) return formatterPath;

	if (!resolvingFormatter) {
		resolvingFormatter = findOrDownload(extensionContext).finally(() => {
			resolvingFormatter = null;
		});
	}

	formatterPath = await resolvingFormatter;
	return formatterPath;
}

async function findOrDownload(context: vscode.ExtensionContext): Promise<string | null> {
	const cached = path.join(context.globalStorageUri.fsPath, BIN_NAME);
	if (fs.existsSync(cached)) return cached;

	try {
		await execFileAsync(BIN_NAME, ["--help"]);
		return BIN_NAME;
	} catch {}

	const dest = path.join(context.globalStorageUri.fsPath, BIN_NAME);
	fs.mkdirSync(path.dirname(dest), { recursive: true });

	const status = vscode.window.setStatusBarMessage("$(sync~spin) Downloading dougfmt...");
	try {
		await download(dest);
		fs.chmodSync(dest, 0o755);
		return dest;
	} catch (e: any) {
		vscode.window.showErrorMessage(`Could not download dougfmt: ${e.message}`);
		try { fs.unlinkSync(dest); } catch {}
		return null;
	} finally {
		status.dispose();
	}
}

function download(dest: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const url = `https://github.com/${REPO}/releases/latest/download/${asset()}`;
		const file = fs.createWriteStream(dest);
		file.on("error", reject);

		const get = (u: string) => {
			https.get(u, { headers: { Accept: "application/octet-stream" } }, res => {
				if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
					get(new URL(res.headers.location, u).href);
					return;
				}
				if (res.statusCode !== 200) {
					reject(new Error(`HTTP ${res.statusCode}`));
					return;
				}
				res.pipe(file);
				file.on("finish", () => { file.close(); resolve(); });
			}).on("error", reject);
		};

		get(url);
	});
}

function asset(): string {
	const arch = process.arch === "arm64" ? "aarch64" : "x86_64";
	const plat = process.platform;
	if (plat === "win32") return `dougfmt-${arch}-pc-windows-msvc.exe`;
	if (plat === "linux") return `dougfmt-${arch}-unknown-linux-gnu`;
	if (plat === "darwin") return `dougfmt-${arch}-apple-darwin`;
	throw new Error(`unsupported platform: ${plat} ${arch}`);
}

class DougFormattingProvider implements vscode.DocumentFormattingEditProvider {
	async provideDocumentFormattingEdits(
		document: vscode.TextDocument,
		_options: vscode.FormattingOptions,
		_token: vscode.CancellationToken
	): Promise<vscode.TextEdit[]> {
		const formatter = await ensureFormatterPath();
		if (!formatter) return [];

		const tmp = path.join(os.tmpdir(), `dougfmt-${crypto.randomUUID()}.doug`);
		fs.writeFileSync(tmp, document.getText());

		try {
			const { stdout } = await execFileAsync(formatter, [tmp]);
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
