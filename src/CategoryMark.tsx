import {
  Brain,
  Lightbulb,
  ScrollText,
  Scale,
  BriefcaseBusiness,
  Coins,
  Cpu,
  Network,
  MessagesSquare,
  Orbit,
  Leaf,
  Palette,
  BookOpen,
  Wrench,
  Telescope,
  Shapes,
} from "lucide-react";
const symbols = {
  Психология: Lightbulb,
  Наука: Telescope,
  История: ScrollText,
  Философия: Scale,
  Бизнес: BriefcaseBusiness,
  "Деньги и экономика": Coins,
  Технологии: Cpu,
  "Человеческий мозг": Brain,
  Отношения: MessagesSquare,
  Космос: Orbit,
  "Биология и природа": Leaf,
  "Искусство и культура": Palette,
  Книги: BookOpen,
  "Практические знания": Wrench,
  "Удивительные факты": Shapes,
  "Логика и парадоксы": Network,
};
export function CategoryMark({
  category,
  size = 16,
}: {
  category: string;
  size?: number;
}) {
  const symbol = Object.entries(symbols).find(([name]) => name === category);
  const Icon = symbol?.[1] ?? BookOpen;
  return <Icon size={size} strokeWidth={1.6} aria-hidden="true" />;
}
