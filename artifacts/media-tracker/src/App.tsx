import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "next-themes";
import NotFound from "@/pages/not-found";
import { AppLayout } from "@/components/layout/app-layout";
import { Home } from "@/pages/home";
import { Search } from "@/pages/search";
import { MediaDetail } from "@/pages/media-detail";
import { WatchlistRedirect } from "@/pages/watchlist-redirect";
import { ListsHubPage } from "@/pages/lists-hub";
import { ListsCollectionsPage } from "@/pages/lists-collections";
import { ListDetailPage } from "@/pages/list-detail";
import { ListNewPage } from "@/pages/list-new";
import { Stats } from "@/pages/stats";
import { BooksPage } from "@/pages/books";
import { BookDetailPage } from "@/pages/book-detail";
import { BookSeriesPage } from "@/pages/book-series";
import { Browse } from "@/pages/browse";
import { PersonDetail } from "@/pages/person-detail";
import { Updates } from "@/pages/updates";
import { WakoCheckPage } from "@/pages/wako-check";
import { AccessPage } from "@/pages/access";
import { BackupPage } from "@/pages/backup";
import { ReleasePage } from "@/pages/release";
import { TvPage } from "@/pages/tv";
import { WatchSyncPage } from "@/pages/watch-sync";
import { getGetWatchlistQueryKey } from "@workspace/api-client-react";

const ONE_DAY_MS = 24 * 60 * 60_000;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnMount: false,
      refetchOnReconnect: false,
      staleTime: ONE_DAY_MS,
      gcTime: ONE_DAY_MS,
    },
  },
});

queryClient.setQueryDefaults(getGetWatchlistQueryKey(), {
  staleTime: 0,
  refetchOnMount: true,
  refetchOnWindowFocus: true,
});
queryClient.setQueryDefaults(["owner-session"], {
  staleTime: 0,
  refetchOnWindowFocus: true,
});

function Router() {
  return (
    <AppLayout>
      <Switch>
        <Route path="/" component={ListsHubPage} />
        <Route path="/tv" component={TvPage} />
        <Route path="/discover" component={Home} />
        <Route path="/search" component={Search} />
        <Route path="/person/:personId" component={PersonDetail} />
        <Route path="/media/:mediaType/:tmdbId" component={MediaDetail} />
        <Route path="/watchlist" component={WatchlistRedirect} />
        <Route path="/lists/new" component={ListNewPage} />
        <Route path="/lists/collections" component={ListsCollectionsPage} />
        <Route path="/lists/:id" component={ListDetailPage} />
        <Route path="/lists" component={ListsHubPage} />
        <Route path="/stats" component={Stats} />
        <Route path="/updates" component={Updates} />
        <Route path="/wako-check" component={WakoCheckPage} />
        <Route path="/access" component={AccessPage} />
        <Route path="/backup" component={BackupPage} />
        <Route path="/release" component={ReleasePage} />
        <Route path="/watch-sync" component={WatchSyncPage} />
        <Route path="/books/lists"><BooksPage key="lists" view="lists" /></Route>
        <Route path="/books/shelf"><BooksPage key="shelf" view="shelf" /></Route>
        <Route path="/books/series" component={BookSeriesPage} />
        <Route path="/books/:bookId" component={BookDetailPage} />
        <Route path="/books"><BooksPage key="tracking" view="tracking" /></Route>
        <Route path="/browse" component={Browse} />
        <Route component={NotFound} />
      </Switch>
    </AppLayout>
  );
}

function App() {
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <Router />
          </WouterRouter>
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;
