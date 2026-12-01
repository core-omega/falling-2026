export const DEFAULT_ROLE_PROMPT = 'Select either "PROTECT" or "DESTROY" to proceed.';

export const ROLES = Object.freeze({
  creator: Object.freeze({
    edgeColor: '#c4ccd7',
    starColor: '#c4ccd7',
    quote: 'The theory produces a good deal but hardly brings us closer to the secret of the Old One. I am at all events convinced that He does not play dice.',
    attribution: 'Albert Einstein',
    paragraphs: [
      'As it turns out, the famous physicist was correct: cosmic war is waged not with dice, but instead with marbles and dominoes. As the protector, you plan and set forth a chain of ineffable events. Your patience and foresight acts to shield your people from the Destroyer and keep the cosmos safe ... but timing is everything!'
    ]
  }),
  destroyer: Object.freeze({
    edgeColor: '#b80f31',
    starColor: '#b80f31',
    quote: 'Einstein, stop telling God what to do.',
    attribution: 'Niels Bohr',
    paragraphs: [
      'Entropy guides the universe. You, however, are chaos: the seed of doubt in the predictability of the cosmos.',
      "For the record: it's not that you hate everything, it's just that you really don't see the point and find yourself wanting to bring that insufferable bastard of a protector down a few pegs. Obviously many will die, but such is a sacrifice that both you and your cosmic counterpart are more than willing to make: it's far more important that you reveal omnipotence as impotence."
    ]
  })
});
