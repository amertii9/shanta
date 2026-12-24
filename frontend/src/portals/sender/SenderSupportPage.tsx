import React from 'react';
import { Link } from 'react-router-dom';
import { Headphones, MapPin, MessageCircle, Phone } from 'lucide-react';
import { Card } from '../../components/ui/Primitives';
import { useLanguage } from '../../context/LanguageContext';

export const SenderSupportPage: React.FC = () => {
  const { t } = useLanguage();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-dash-text">
          {t('Contact & Support')}
        </h1>
        <p className="text-[13px] text-dash-muted">
          {t('Reach Shanta logistics staff in Dubai (UAE) or Addis Ababa (Ethiopia)')}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <Card className="p-6">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#3A36DB]/20 text-dash-primaryText">
            <MapPin className="h-6 w-6" />
          </div>
          <h2 className="text-[18px] font-medium text-dash-text">{t('Dubai Collection Hub (UAE)')}</h2>
          <p className="mt-1 text-[13px] text-dash-muted">
            {t('For Deira / Naif package drop-offs, pickups, and pre-flight baggage scheduling.')}
          </p>
          <div className="mt-5 space-y-2.5">
            <a
              href="tel:+971500000000"
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[8px] bg-[#3A36DB] px-4 py-3 text-center text-sm font-semibold text-white transition hover:-translate-y-0.5 hover:bg-[#4945EC] hover:shadow-[0_4px_14px_rgba(58,54,219,0.4)]"
            >
              <Phone className="h-4 w-4 shrink-0" /> {t('Call Dubai Dispatch (+971 50 000 0000)')}
            </a>
            <a
              href="https://wa.me/971500000000"
              target="_blank"
              rel="noreferrer"
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[8px] border border-dash-border bg-dash-input px-4 py-3 text-center text-sm font-semibold text-dash-text transition hover:border-[#6C72FF]/50 hover:bg-dash-surfaceAlt"
            >
              <MessageCircle className="h-4 w-4 shrink-0 text-dash-success" /> {t('WhatsApp Dubai Desk')}
            </a>
          </div>
        </Card>

        <Card className="p-6">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#CB3CFF]/15 text-dash-accentText">
            <Headphones className="h-6 w-6" />
          </div>
          <h2 className="text-[18px] font-medium text-dash-text">{t('Ethiopia Delivery Office')}</h2>
          <p className="mt-1 text-[13px] text-dash-muted">
            {t('For Addis Ababa arrivals, local delivery coordination, and Telebirr / bank payment checks.')}
          </p>
          <div className="mt-5 space-y-2.5">
            <a
              href="tel:+251910000000"
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[8px] bg-[#3A36DB] px-4 py-3 text-center text-sm font-semibold text-white transition hover:-translate-y-0.5 hover:bg-[#4945EC] hover:shadow-[0_4px_14px_rgba(58,54,219,0.4)]"
            >
              <Phone className="h-4 w-4 shrink-0" /> {t('Call Addis Office (+251 91 000 0000)')}
            </a>
            <Link
              to="/packages"
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[8px] border border-dash-border bg-dash-input px-4 py-3 text-center text-sm font-semibold text-dash-text transition hover:border-[#6C72FF]/50 hover:bg-dash-surfaceAlt"
            >
              {t('Track My Package Status')}
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
};
