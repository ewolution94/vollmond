// The game over HTTP, on Folio's shared room API (vendor/ewo/server/room-api.mjs): the routes, body
// limits, errors and the event stream are there; here is what's Vollmond's.
//
// The actions a page posts to /api/rooms/:code/<action>, with its token in `x-vollmond-token`: settings,
// start, move, control, rematch, end, abort, bot, unbot, kick, leave, avatar.
//
// The stream's events have no name: each is the room as this page may see it. It carries only what its
// player may know (a card, a night's result or the pack's whispers never reach anyone else's page), and
// the big screen's, without `p`, holds no secrets.

import {
  AVATAR, DEBATE_CHOICES, DEFAULT_SETTINGS, FIRST_NIGHT, GameError, LIMITS, MAX_BOTS, MODES, NIGHT_CHOICES,
  REVEAL, RuleError, SEER, TIES, VOTES, WHERE, catalogue,
} from './game.mjs';
import { MIN_PLAYERS, ONE_NIGHT } from './roles.mjs';
import { createRoomApi } from '../vendor/ewo/server/room-api.mjs';

/**
 * @param {{ games: ReturnType<typeof import('./game.mjs').createGames> }} options
 */
export function createApi({ games }) {
  return createRoomApi({
    games,
    token: 'x-vollmond-token',
    errors: [GameError, RuleError],
    limit: 4096,
    named: false,
    config: () => ({
      roles: catalogue(),
      minPlayers: MIN_PLAYERS,
      oneNight: ONE_NIGHT,
      maxPlayers: LIMITS.players,
      maxBots: MAX_BOTS,
      avatar: AVATAR,
      choices: {
        mode: MODES,
        where: WHERE,
        night: NIGHT_CHOICES,
        debate: DEBATE_CHOICES,
        reveal: REVEAL,
        votes: VOTES,
        tie: TIES,
        firstNight: FIRST_NIGHT,
        seer: SEER,
      },
      defaults: DEFAULT_SETTINGS,
    }),
  });
}
