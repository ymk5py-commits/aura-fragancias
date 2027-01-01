/* GET /api/panel-version: qué versión está publicada, para que un panel que quedó abierto sepa si es la anterior. */
import { panelVersion } from '../../../lib/panelVersion';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = () => Response.json({ version: panelVersion(process.env) }, { headers: { 'Cache-Control': 'no-store' } });
