import {
  IconBolt,
  IconChain,
  IconHome,
  IconSun,
} from '@/components/icons';
import { formatKwh, formatKw, pluralize } from '@/lib/format';

export function SummaryStrip({ summary }) {
  const items = [
    {
      label: 'Production',
      value: formatKw(summary.productionKw),
      unit: 'kW',
      note: `Across ${pluralize(summary.householdCount, 'solar meter')}`,
      icon: <IconSun />,
      tone: '',
    },
    {
      label: 'Consumption',
      value: formatKw(summary.consumptionKw),
      unit: 'kW',
      note: `Across ${pluralize(summary.householdCount, 'household load')}`,
      icon: <IconHome />,
      tone: '',
    },
    {
      label: 'Available surplus',
      value: formatKw(summary.availableSurplusKw),
      unit: 'kW',
      note: 'Offered to the microgrid',
      icon: <IconBolt />,
      tone: 'is-green',
    },
    {
      label: 'Energy exchanged',
      value: formatKwh(summary.exchangedKwh),
      unit: 'kWh',
      note: `${pluralize(summary.exchangeCount, 'settled transfer')}`,
      icon: <IconChain />,
      tone: 'is-green',
    },
  ];

  return (
    <section className="summary-strip" aria-label="System summary">
      {items.map((item) => (
        <div className={`summary-item ${item.tone}`} key={item.label}>
          <div className="summary-label">
            <span>{item.label}</span>
            {item.icon}
          </div>
          <div className="summary-value">
            {item.value}
            <span className="summary-unit">{item.unit}</span>
          </div>
          <p className="summary-note">{item.note}</p>
        </div>
      ))}
    </section>
  );
}
