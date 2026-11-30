// The kesari theme. `astryx experimental theme editor` wrote this file once and never changes it again.
// The checked settings live in kesari.settings.json and the generated kesari.settings.ts;
// change them with `astryx experimental theme editor set kesari ...`. Add your own changes below: they win over the settings.
import {defineTheme} from '@astryxdesign/core/theme';
import {kesariSettings} from './kesari.settings';

export const kesariTheme = defineTheme({
  extends: kesariSettings,
  name: 'kesari',
});
