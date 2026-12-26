// A ONE-OFF PROBE, never merged: the two new sections on a real Android with invented answers.
import React from 'react';
import { AppRegistry } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { initI18n, setLocale } from './src/i18n/index.android';
import { api } from './src/services/api';
import { setOfflineScope } from './src/services/offline-scope';
import { useAuthStore } from './src/store/auth';
import { useBootstrapStore } from './src/store/bootstrap';
import AttendanceNavigator from './src/attendance/AttendanceNavigator';
import { officeAgent, officeBootstrap } from './test-support/office-attendance';

const line = (key, section, cents, how = null) => ({ key, section, cents, how, name: null, hand: false });
const answers = {
  getKabinetPanel: { person: { name: 'Aylin Demo', role: 'EMPLOYEE' }, company: { name: 'Nümunə MMC' }, timezone: 'Asia/Baku', today: { date: '2027-01-11', status: 'STARTED', startedAt: '2027-01-11T05:02:00.000Z', completedAt: null, workedSeconds: 7200 },
    leave: { state: 'READY', remainingDays: 14 }, documents: { turn: 0, signed: 3, first: null }, requests: { pending: 1 }, file: { percent: 100, missing: 0 }, month: { workedDays: 7, lateCount: 1 }, colleagues: 12, lead: null, news: null, pay: '2026-12', certificates: { waiting: 0, ready: 1 } },
  getKabinetPay: { slips: [{ month: '2026-12', paidOn: '2026-12-28', currency: 'AZN', result: { pay: 74002, lines: [line('salary', 'paid', 118182, { kind: 'salary', monthly: 130000, worked: 20, of: 22, changed: false }), line('incomeTax', 'withheld', 4180, { kind: 'tax', base: 118182, relief: 20000 }), line('advance', 'given', 40000, { kind: 'on', day: '2026-12-15' })] } }] },
  getKabinetCertificates: { certificates: [{ id: 'cert-file', kind: 'pay', state: 'ready', addressee: 'Bank', askedAt: '2027-01-05T06:00:00.000Z', number: '5-A', issuedOn: '2027-01-08', delivery: 'file' }] },
};
for (const [name, data] of Object.entries(answers)) api[name] = async () => ({ success: true, data });
api.kabinetFileSource = () => ({ uri: 'https://cdn.jsdelivr.net/gh/mozilla/pdf.js@v4.0.379/test/pdfs/basicapi.pdf', headers: { Authorization: 'Bearer probe' } });
useAuthStore.setState({ isLoading: false, isLoggedIn: true, agent: officeAgent });
useBootstrapStore.setState({ data: officeBootstrap(), routeFieldAccess: 'enabled' });
setOfflineScope(officeAgent.organizationId, officeAgent.id);
// Everything below is the app's own: the navigator with its tabs, the sections, the push reader.
AppRegistry.registerComponent('LeadDriveRouteField', () => () => {
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => { void initI18n().then(() => setLocale('az')).then(() => setReady(true)); }, []);
  return ready ? <SafeAreaProvider><AttendanceNavigator /></SafeAreaProvider> : null;
});
