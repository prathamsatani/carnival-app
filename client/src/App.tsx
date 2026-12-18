import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { Redirect, Route, Switch } from "wouter";
import { queryClient, useLive } from "@/lib/api";
import { Toaster } from "@/components/ui/toaster";
import { AttendeeShell, History, Home, LoginLanding, Menu, More, NotLoggedIn, Orders, Play } from "@/pages/attendee";
import { Announcements, StaffMessages } from "@/pages/broadcasts";
import { GuidePage } from "@/pages/guide";
import { MyGames } from "@/pages/games";
import { Desk, StaffLogin, StaffShell, can, type Staff } from "@/pages/staff";
import { KitchenMenu, KitchenQueue } from "@/pages/kitchen";
import { AdminBroadcastsPage, AdminDashboardPage, AdminLedgerPage, AdminPeoplePage, AdminSetupPage } from "@/pages/admin";

type Session = { attendee?: { id: number; name: string }; staff?: Staff };

function Routes() {
  const session = useQuery<Session>({ queryKey: ["/api/session"] });
  const s = session.data;
  useLive(s?.attendee ? `a${s.attendee.id}` : s?.staff ? `s${s.staff.id}` : null);
  if (!s) return null;

  const staffHome = s.staff && (can(s.staff, "desk") ? "/desk" : can(s.staff, "kitchen") ? "/kitchen" : can(s.staff, "game_manager") ? "/games" : "/admin");
  const staffPage = (role: string, page: React.ReactNode) =>
    !s.staff ? <Redirect to="/staff/login" />
      : can(s.staff, role) ? <StaffShell staff={s.staff}>{page}</StaffShell> : <Redirect to={staffHome!} />;
  const attendeePage = (page: React.ReactNode) =>
    s.attendee ? <AttendeeShell>{page}</AttendeeShell> : s.staff ? <Redirect to={staffHome!} /> : <NotLoggedIn />;

  return (
    <Switch>
      <Route path="/l/:secret"><LoginLanding /></Route>
      <Route path="/staff/login">{s.staff ? <Redirect to={staffHome!} /> : <StaffLogin />}</Route>
      <Route path="/staff">{s.staff ? <Redirect to={staffHome!} /> : <Redirect to="/staff/login" />}</Route>
      <Route path="/desk">{staffPage("desk", <Desk staff={s.staff!} />)}</Route>
      <Route path="/kitchen">{staffPage("kitchen", <KitchenQueue />)}</Route>
      <Route path="/kitchen/menu">{staffPage("kitchen", <KitchenMenu />)}</Route>
      <Route path="/admin">{staffPage("admin", <AdminDashboardPage />)}</Route>
      <Route path="/admin/people/:section?">{staffPage("admin", <AdminPeoplePage />)}</Route>
      <Route path="/admin/ledger">{staffPage("admin", <AdminLedgerPage />)}</Route>
      <Route path="/admin/broadcasts">{staffPage("admin", <AdminBroadcastsPage />)}</Route>
      <Route path="/admin/setup/:section?">{staffPage("admin", <AdminSetupPage />)}</Route>
      <Route path="/messages">{s.staff ? <StaffShell staff={s.staff}><StaffMessages /></StaffShell> : <Redirect to="/staff/login" />}</Route>
      <Route path="/games">{staffPage("game_manager", <MyGames />)}</Route>
      <Route path="/menu">{attendeePage(<Menu />)}</Route>
      <Route path="/play">{attendeePage(<Play />)}</Route>
      <Route path="/orders">{attendeePage(<Orders />)}</Route>
      <Route path="/history">{attendeePage(<History />)}</Route>
      <Route path="/guide">{attendeePage(<GuidePage />)}</Route>
      <Route path="/more">{attendeePage(<More />)}</Route>
      <Route path="/news">{attendeePage(<Announcements />)}</Route>
      <Route>{attendeePage(<Home />)}</Route>
    </Switch>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Routes />
      <Toaster />
    </QueryClientProvider>
  );
}
