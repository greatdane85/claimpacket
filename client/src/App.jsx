import { matchRoute, MetaProvider, RouteProvider, SessionProvider, useRoute } from './session.jsx';
import { Shell } from './ui.jsx';
import { BridgePage } from './pages/Bridge.jsx';
import { DashboardPage } from './pages/Dashboard.jsx';
import { NewPacketPage } from './pages/NewPacket.jsx';
import { PacketPage } from './pages/Packet.jsx';
import { PrintPage } from './pages/Print.jsx';

function Routes() {
  const { path, go } = useRoute();
  const route = matchRoute(path);
  if (route.name === 'home') return <DashboardPage />;
  if (route.name === 'new') return <NewPacketPage />;
  if (route.name === 'bridge') return <BridgePage />;
  if (route.name === 'print') return <PrintPage id={route.id} />;
  if (route.name === 'packet') return <PacketPage id={route.id} homeownerView={!!route.homeowner} reportView={!!route.report} />;
  return (
    <section className="page-head">
      <p className="kicker">Missing page</p>
      <h1>That address is not in ClaimPacket.</h1>
      <button className="btn btn-primary" type="button" onClick={() => go('/')}>
        Back to packets
      </button>
    </section>
  );
}

export function App() {
  return (
    <SessionProvider>
      <RouteProvider>
        <MetaProvider>
          <Shell>
            <Routes />
          </Shell>
        </MetaProvider>
      </RouteProvider>
    </SessionProvider>
  );
}
