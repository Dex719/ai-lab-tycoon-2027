// Корень интерфейса: главное меню, партия основной игры или глава режима «История».

import { Game } from './Game';
import { MainMenu } from './MainMenu';
import { useGame } from './store';
import { StoryGame } from './story/StoryGame';
import { useStory } from './story/storyStore';
import { TooltipLayer } from './Tooltip';

export function App() {
  const s = useGame();
  const story = useStory();
  return (
    <>
      {story ? <StoryGame key={story.seed} s={story} /> : s ? <Game key={s.seed} s={s} /> : <MainMenu />}
      <TooltipLayer />
    </>
  );
}
