import { TestFramework } from '@/types';
import { SpecSuite } from '../types';
import { renderArtillery } from './artillery';
import { renderRestAssured } from './java';
import { renderJavaScript } from './javascript';
import { renderKarate } from './karate';
import { renderPostman } from './postman';
import { renderPython } from './python';

/** Writes a suite as one self-contained file for the chosen framework. */
export function renderSuite(suite: SpecSuite, framework: TestFramework): string {
  switch (framework) {
    case 'pytest':
    case 'httpx': return renderPython(suite, framework);
    case 'postman': return renderPostman(suite);
    case 'restassured': return renderRestAssured(suite);
    case 'karate': return renderKarate(suite);
    case 'artillery': return renderArtillery(suite);
    default: return renderJavaScript(suite, framework);
  }
}
