// Syncfusion setup for the workspace: the license key and the Fluent 2 theme styles. Imported by the workspace, which
// loads after sign-in, so the sign-in page downloads none of it.
import { registerLicense } from '@syncfusion/ej2-base';
import '@syncfusion/ej2-fluent2-theme/styles/base/base.css';
// Loading spinner and inputs, shared by the grid's filter row and the AI Builder. The grid's own stylesheets load
// with it (see components/GridView.tsx). Charts draw their own SVG and need no stylesheet.
import '@syncfusion/ej2-fluent2-theme/styles/spinner/spinner.css';
import '@syncfusion/ej2-fluent2-theme/styles/input/input.css';
// AI AssistView (the AI Builder conversation) and the controls it is built from.
import '@syncfusion/ej2-fluent2-theme/styles/button/button.css';
import '@syncfusion/ej2-fluent2-theme/styles/textarea/textarea.css';
import '@syncfusion/ej2-fluent2-theme/styles/toolbar/toolbar.css';
import '@syncfusion/ej2-fluent2-theme/styles/tooltip/tooltip.css';
import '@syncfusion/ej2-fluent2-theme/styles/ai-assistview/ai-assistview.css';

// Read from SYNCFUSION_LICENSE_KEY in the project's .env. Without it the components show the trial banner.
const licenseKey = import.meta.env.SYNCFUSION_LICENSE_KEY;
if (licenseKey) registerLicense(licenseKey);
