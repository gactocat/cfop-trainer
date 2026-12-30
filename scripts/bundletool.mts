// Google's bundletool, which reads app bundles and makes the APKs Google Play
// would hand out (docs/android.md): this one version, fetched once and
// taken only when it is the file it was.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const VERSION = '1.18.3';
const SHA256 = 'a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29';
const JAR = join(process.env.RUNNER_TEMP ?? tmpdir(), `bundletool-${VERSION}.jar`);

export async function bundletool(...args: string[]): Promise<string> {
  if (!existsSync(JAR)) {
    const answer = await fetch(`https://github.com/google/bundletool/releases/download/${VERSION}/bundletool-all-${VERSION}.jar`);
    if (!answer.ok) throw new Error(`bundletool: ${answer.status}`);
    writeFileSync(JAR, Buffer.from(await answer.arrayBuffer()));
  }
  const hash = createHash('sha256').update(readFileSync(JAR)).digest('hex');
  if (hash !== SHA256) throw new Error(`${JAR} is not bundletool ${VERSION}: ${hash}`);
  return execFileSync('java', ['-jar', JAR, ...args], { encoding: 'utf8', maxBuffer: 256e6 });
}
