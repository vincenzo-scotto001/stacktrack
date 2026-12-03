import React, { useEffect } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { PageLoader, ErrorState } from '../ui/States';

/** Pages that need a signed-in player. */
export function RequireAuth() {
  const { session, loading, profileError } = useAuth();
  const location = useLocation();
  if (session === undefined) return <PageLoader />;
  if (!session) return <Navigate to="/signin" replace state={{ from: location.pathname }} />;
  if (profileError) {
    return (
      <div className="page page-narrow">
        <ErrorState error={profileError} onRetry={() => window.location.reload()} />
      </div>
    );
  }
  if (loading) return <PageLoader />;
  return <Outlet />;
}

/** Landing and auth pages: signed-in players go straight to their dashboard. */
export function PublicOnly() {
  const { session, recovering, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  // Sign out and Delete account come here first with `leaving`, and the
  // session ends once we're here. Ending it on the private page instead
  // would send the player to Sign in on the way out.
  const leaving = !!location.state?.leaving;
  useEffect(() => {
    if (!leaving || !session) return;
    (async () => {
      await signOut();
      // Forget the flag so Back to this page later doesn't sign out again
      navigate(location.pathname, { replace: true, state: null });
    })();
  }, [leaving, session, signOut, navigate, location.pathname]);
  if (session === undefined) return <PageLoader />;
  if (session && !recovering && !leaving) {
    return <Navigate to={location.state?.from || '/dashboard'} replace />;
  }
  return <Outlet />;
}
