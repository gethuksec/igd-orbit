import { useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { useRegisterSW } from 'virtual:pwa-register/react';

const UPDATE_TOAST_ID = 'orbit-pwa-update';
const UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000;

function isPrintRoute(pathname: string): boolean {
  return (
    pathname.includes('/print') ||
    pathname.includes('/offline-receipt') ||
    pathname.includes('/label-print')
  );
}

function PwaUpdateListener() {
  const { pathname } = useLocation();
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const legacyCleanupDoneRef = useRef(false);
  const updatingRef = useRef(false);
  const reloadingRef = useRef(false);

  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, reg) {
      if (!legacyCleanupDoneRef.current && 'caches' in window) {
        legacyCleanupDoneRef.current = true;
        window.caches
          .keys()
          .then((names) =>
            Promise.all(
              names
                .filter((name) => name.startsWith('igd-erp-') || name.startsWith('igd-employee-'))
                .map((name) => window.caches.delete(name)),
            ),
          )
          .catch(() => {});
      }
      if (reg) {
        setRegistration(reg);
      }
    },
    onRegisterError(error) {
      console.error('SW registration failed:', error);
    },
  });

  useEffect(() => {
    const reg = registration;
    if (!reg) return;

    const checkForUpdate = () => {
      if (!navigator.onLine || !reg || reg.installing) return;
      reg.update().catch(() => {});
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdate();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', checkForUpdate);
    const intervalId = window.setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL_MS);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', checkForUpdate);
      window.clearInterval(intervalId);
    };
  }, [registration]);

  useEffect(() => {
    if (!needRefresh || !('serviceWorker' in navigator)) return;

    const handleControllerChange = () => {
      if (!reloadingRef.current) {
        reloadingRef.current = true;
        window.location.reload();
      }
    };

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
    };
  }, [needRefresh]);

  const onPrintRoute = isPrintRoute(pathname);

  useEffect(() => {
    if (!needRefresh) return;
    if (onPrintRoute) {
      toast.dismiss(UPDATE_TOAST_ID);
      return;
    }

    const handleUpdate = (event: MouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      if (updatingRef.current) return;
      updatingRef.current = true;
      toast.loading('Memperbarui aplikasi...', {
        id: UPDATE_TOAST_ID,
        duration: Infinity,
        dismissible: false,
        closeButton: false,
        className: 'print:hidden',
      });
      void updateServiceWorker(true);
    };

    toast.info('Versi baru ORBIT tersedia', {
      id: UPDATE_TOAST_ID,
      description: 'Perbarui aplikasi untuk melanjutkan dengan versi terbaru.',
      duration: Infinity,
      dismissible: false,
      closeButton: false,
      className: 'print:hidden',
      action: {
        label: 'Perbarui',
        onClick: handleUpdate,
      },
    });

    return () => {
      toast.dismiss(UPDATE_TOAST_ID);
    };
  }, [needRefresh, onPrintRoute, updateServiceWorker]);

  return null;
}

export function PwaUpdatePrompt() {
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => Promise.all(registrations.map((reg) => reg.unregister())))
      .catch(() => {});
  }, []);

  if (import.meta.env.DEV) return null;
  return <PwaUpdateListener />;
}
