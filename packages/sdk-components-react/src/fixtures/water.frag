#version 300 es
precision mediump float;
uniform float amount;
out vec4 color;
void main() { color = vec4(amount, 0.0, 0.0, 1.0); }
