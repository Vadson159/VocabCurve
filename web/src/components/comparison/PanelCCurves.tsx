import { useMemo } from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import type { ComparisonResult } from '../../hooks/useComparisonData';
import { useLanguage } from '../../App';

interface PanelCCurvesProps {
  data: ComparisonResult;
}

const PALETTE = [
  '#d97757',
  '#4a8b9d',
  '#d4a373',
  '#6c809a',
  '#b56576',
  '#e5989b',
  '#355070',
  '#6d597a',
];

export function PanelCCurves({ data }: PanelCCurvesProps) {
  const { language } = useLanguage();

  const textLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of data.texts) map.set(t.id, t.label);
    return map;
  }, [data.texts]);

  const chartData = useMemo(() => {
    // Index each text's curve by section once for O(1) lookup across 101 points
    const curveLookups = data.texts.map((text) => {
      const bySection = new Map<number, { cumulative: number; newStems: number }>();
      for (const c of text.curve) bySection.set(c.section, c);
      return {
        id: text.id,
        sections: text.sections,
        bySection,
        last: text.curve[text.curve.length - 1],
      };
    });

    const normalizedData: Record<string, number>[] = new Array(101);
    for (let i = 0; i <= 100; i++) {
      const point: Record<string, number> = { percent: i };
      for (const t of curveLookups) {
        if (i === 0) {
          point[`${t.id}_cumulative`] = 0;
          point[`${t.id}_new`] = 0;
          continue;
        }
        const targetSection = Math.min(t.sections - 1, Math.floor((i / 100) * t.sections));
        const curvePoint = t.bySection.get(targetSection) || t.last;
        if (curvePoint) {
          point[`${t.id}_cumulative`] = curvePoint.cumulative;
          point[`${t.id}_new`] = curvePoint.newStems;
        }
      }
      normalizedData[i] = point;
    }

    return normalizedData;
  }, [data.texts]);

  return (
    <div className="bg-card border border-border rounded-xl p-6 md:p-8 shadow-sm">
      <div className="mb-8">
        <h2 className="text-2xl font-serif text-primary mb-2">
          {language === 'ru' ? 'Сравнение кривых словарного запаса' : 'Vocabulary Curves Compared'}
        </h2>
        <p className="text-muted-foreground">
          {language === 'ru'
            ? 'Накопленный словарный запас по ходу каждого текста (нормализовано до 0-100%). Более крутые кривые означают бо́льшую плотность словарного запаса и сложность.'
            : 'Cumulative unique words over the course of each text (normalized to 0-100% completion). Steeper curves indicate higher vocabulary density and difficulty.'}
        </p>
      </div>

      <div className="h-[400px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
            <XAxis
              dataKey="percent"
              stroke="var(--color-muted-foreground)"
              tick={{ fill: 'var(--color-muted-foreground)', fontSize: 12 }}
              tickFormatter={(val) => `${val}%`}
              tickMargin={10}
            />
            <YAxis
              stroke="var(--color-muted-foreground)"
              tick={{ fill: 'var(--color-muted-foreground)', fontSize: 12 }}
              tickFormatter={(val) => val.toLocaleString()}
              tickMargin={10}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: 'var(--color-card)',
                borderColor: 'var(--color-border)',
                borderRadius: '0.5rem',
                color: 'var(--color-foreground)',
              }}
              itemStyle={{ color: 'var(--color-foreground)' }}
              labelFormatter={(val) => `${val}% through text`}
              formatter={(value: any, name: any) => {
                const textId = String(name).replace(/_cumulative$/, '');
                return [Number(value).toLocaleString(), textLabelMap.get(textId) || String(name)];
              }}
            />
            <Legend
              verticalAlign="top"
              height={36}
              formatter={(value) => {
                const textId = value.replace(/_cumulative$/, '');
                return <span className="text-foreground ml-2">{textLabelMap.get(textId) || value}</span>;
              }}
            />

            {data.texts.map((text, i) => (
              <Line
                key={text.id}
                type="monotone"
                dataKey={`${text.id}_cumulative`}
                name={`${text.id}_cumulative`}
                stroke={PALETTE[i % PALETTE.length]}
                strokeWidth={3}
                dot={false}
                activeDot={{ r: 6, fill: PALETTE[i % PALETTE.length] }}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
