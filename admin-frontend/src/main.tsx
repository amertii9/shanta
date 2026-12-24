import React from 'react';
import ReactDOM from 'react-dom/client';
import { configureAuthStorage } from '@shared/api/client';
import App from './App';
import './index.css';

configureAuthStorage({
  tokenKey: 'shanta_sira_admin_token',
  unauthorizedEvent: 'shanta-admin:unauthorized',
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
