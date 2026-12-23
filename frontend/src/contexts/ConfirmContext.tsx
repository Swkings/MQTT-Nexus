import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { FormDialog } from '../components/FormDialog';

type Confirm = (title: string, message: string, action: string) => Promise<boolean>;
interface Request {
  title: string;
  message: string;
  action: string;
  resolve: (accepted: boolean) => void;
}

const ConfirmContext = createContext<Confirm | null>(null);

// Keep confirmation available in WebViews without JavaScript dialog delegates.
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [requests, setRequests] = useState<Request[]>([]);
  const confirm = useCallback<Confirm>((title, message, action) => new Promise<boolean>(resolve => {
    setRequests(queue => [...queue, { title, message, action, resolve }]);
  }), []);
  const request = requests[0];

  function finish(accepted: boolean) {
    setRequests(queue => queue.slice(1));
    request.resolve(accepted);
  }

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {request && (
        <FormDialog title={request.title} icon={TriangleAlert} onClose={() => finish(false)} className="max-w-sm">
          <p className="p-5 text-sm wrap-anywhere">{request.message}</p>
          <footer className="flex justify-end gap-2 border-t px-5 py-3">
            <button type="button" data-initial-focus className="nx-button" onClick={() => finish(false)}>Cancel</button>
            <button type="button" className="nx-primary" onClick={() => finish(true)}>{request.action}</button>
          </footer>
        </FormDialog>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error('useConfirm must be used within a ConfirmProvider');
  return confirm;
}
