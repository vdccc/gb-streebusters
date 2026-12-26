import { bot, circle, cue, line, move, place, plate, solid, trace } from './art-plate';

// The striped edge and inward arrows are shared by all three staging areas.
function apron() {
  return (
    solid('M72 61H144V84H77V74H72Z', 'inset') +
    line('M72 75V61H142', 'secondary') +
    line('M76 70L80 65M84 70L88 65M92 70L96 65M100 70L104 65', 'hazard', 3) +
    line('M115 65L121 69L115 73M124 65L130 69L124 73', 'hazard', 2.5)
  );
}

function canyon() {
  return (
    solid('M0 61H46V72H39V84H0Z', 'inset') +
    line('M2 61H46V72H39V80', 'secondary') +
    line('M26 68H51V76M69 68H77M5 77H25M81 79H110', 'line', 3) +
    apron()
  );
}

function ramp(x: number, start: number, deck = 60) {
  const gate = line(`M0 0L19 ${60 - deck}`, 'hazard', 4);
  return place(x, deck, cue('pivot', gate, start, 240));
}

function offload(x: number, start: number, deck = 60) {
  return (
    move(x - 131, deck - 60, bot(131, 52, 0.68), start, 490) +
    move(x - 114, deck - 60, bot(114, 52, 0.68), start + 140, 350)
  );
}

function ship() {
  const hull =
    line('M13 46H65L60 66H23L13 57ZM19 46V30H39V46', 'reading', 2, 'inset') +
    line('M17 29H41M28 29V13M28 15H36', 'secondary', 2.5) +
    line('M24 36H27M32 36H35', 'water', 3) +
    line('M19 54H60', 'hazard', 3) +
    circle(33, 54, 4, 'reading');
  const sea = line('M3 66Q9 62 15 66T27 66T39 66T51 66T63 66T75 66M17 74H34M47 76H57', 'water');
  const cargo = ramp(63, 470, 46) + offload(51, 710, 46);
  return move(-37, 0, hull + cargo, 0, 470) + sea + apron();
}

function carrier() {
  const rotors =
    line('M52 6H78M102 6H128M65 6V16H115V6', 'reading', 2.5) +
    line('M60 11H70V20H60ZM110 11H120V20H110Z', 'secondary', 2, 'line') +
    line('M73 13L78 9H102L107 13L103 23H77Z', 'reading', 2, 'inset') +
    line('M84 15H96', 'water', 3);
  const pallet =
    line('M73 58H107M73 54V60M107 54V60', 'hazard', 3) +
    bot(82, 48, 0.62) +
    move(-33, -4, bot(131, 52, 0.68), 810, 490);
  const hoist =
    line('M77 23V43M103 23V43', 'secondary') +
    trace('M77 43V58', 'secondary', 2, 460, 350) +
    trace('M103 43V58', 'secondary', 2, 460, 350) +
    move(0, -15, pallet, 460, 350);
  return canyon() + move(-48, 0, rotors + hoist, 0, 460);
}

function catapult() {
  const arm = line('M-6 8L15-12H28', 'secondary', 4) + line('M9-20L15-12', 'hazard', 3);
  const pod =
    line('M79 42L84 37H96L101 42V60H79Z', 'reading', 2, 'inset') +
    line('M83 42H85M95 42H97M83 56H85M95 56H97', 'hazard', 2.5) +
    ramp(101, 650) +
    offload(90, 890);
  const flight = cue('lob', pod, 190, 460);
  const cradle = place(29, 54, cue('pivot', arm + place(-29, -54, flight), 0, 190));
  return (
    canyon() +
    line('M13 60L29 46L42 60Z', 'secondary', 2, 'inset') +
    '<path d="M44 35Q67-10 90 49" stroke="var(--hazard)" stroke-dasharray="3 5"/>' +
    cradle +
    circle(29, 54, 5, 'reading', 2.5)
  );
}

export const transportArt = {
  'transport:ship': plate(
    'M3 16H29L24 24H8ZM8 16V9H21V16M13 9V4H18M3 28Q6 25 10 28T18 28T26 28H29',
    ship,
  ),
  'transport:carrier': plate(
    'M2 5H12M20 5H30M7 5V11H25V5M11 11V19M21 11V19M7 19H25V27H7ZM12 23H20',
    carrier,
  ),
  'transport:catapult': plate(
    'M3 27H21L12 18ZM8 22L20 10M16 6L20 10L25 12M23 3H28L30 6L27 9H23L21 6Z',
    catapult,
  ),
};
