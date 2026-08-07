// Starter programs shown as one-click examples in the PenScript editor.

const EXAMPLES = [
    {
        name: 'Square',
        code: `// Draw a square
pen color blue
pen size 3
repeat 4 {
  move 100
  turn 90
}`
    },
    {
        name: 'Star',
        code: `// A five pointed star
pen color yellow
pen size 3
repeat 5 {
  move 150
  turn 144
}`
    },
    {
        name: 'Spiral',
        code: `// A colorful spiral
pen size 2
set len 5
repeat 90 {
  pen color #ff00aa
  move len
  turn 24
  change len 3
}`
    },
    {
        name: 'Flower',
        code: `// Rotating squares make a flower
pen size 2
set hue 0
repeat 36 {
  repeat 4 {
    move 80
    turn 90
  }
  turn 10
}`
    },
    {
        name: 'Random walk',
        code: `// The turtle wanders randomly
pen size 2
pen color purple
repeat 60 {
  move randint(10, 40)
  turn randint(-90, 90)
}
say "done!"`
    },
    {
        name: 'Sunburst',
        code: `// Lines shooting from the center
pen size 1
set i 0
repeat 60 {
  goto 0 0
  pen color #22d3ee
  point i
  move 160
  change i 6
}`
    }
];

export default EXAMPLES;
