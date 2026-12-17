import { Navigate } from 'react-router-dom';
import { useMe } from '@/features/auth/api/use-me';
import { staffLandingPath } from '@/features/staff/nav';

/** `/staff` redirects to the first staff section this user can access. */
export function StaffIndexRedirect() {
  const { data: me } = useMe();
  return <Navigate to={staffLandingPath(me?.roles ?? []).replace(/^\/staff\//, '')} replace />;
}
