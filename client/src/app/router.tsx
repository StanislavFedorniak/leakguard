import { createBrowserRouter, type RouteObject } from 'react-router';
import { RequireAuth } from '@/features/auth/RequireAuth';
import { FindingPage } from '@/pages/finding/FindingPage';
import { FindingsPage } from '@/pages/findings/FindingsPage';
import { HomePage } from '@/pages/home/HomePage';
import { LoginPage } from '@/pages/login/LoginPage';
import { NotFoundPage } from '@/pages/not-found/NotFoundPage';
import { RepositoriesPage } from '@/pages/repositories/RepositoriesPage';
import { RepositoryPage } from '@/pages/repository/RepositoryPage';
import { RulesPage } from '@/pages/rules/RulesPage';
import { ScanPage } from '@/pages/scan/ScanPage';
import { Layout } from './Layout';

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'login', element: <LoginPage /> },
      {
        element: <RequireAuth />,
        children: [
          { path: 'repositories', element: <RepositoriesPage /> },
          { path: 'repositories/:repositoryId', element: <RepositoryPage /> },
          { path: 'installations/:installationId/rules', element: <RulesPage /> },
          { path: 'scans/:scanId', element: <ScanPage /> },
          { path: 'findings', element: <FindingsPage /> },
          { path: 'findings/:findingId', element: <FindingPage /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
