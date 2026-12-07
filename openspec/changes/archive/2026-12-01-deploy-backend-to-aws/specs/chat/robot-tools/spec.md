## Purpose

Keeps the robot chassis, robot arm and camera tools out of the backend until robot control lives in its own container, so the assistant never offers actions it cannot perform and the backend starts without any robot-specific native library.

## ADDED Requirements

### Requirement: Robot tools are not offered to the model

The backend SHALL NOT offer the `control_robot`, `control_arm` or `capture_image` tools to the model. All other tools SHALL continue to be offered and to behave as before.

#### Scenario: Tool list excludes the robot tools

WHEN a user sends a chat message
THEN the tools offered to the model SHALL NOT include `control_robot`, `control_arm` or `capture_image`.

#### Scenario: Other tools are unaffected

WHEN a user sends a chat message
THEN task, calendar and every other non-robot tool SHALL still be offered and SHALL behave as before.

#### Scenario: User asks for a robot action

WHEN a user asks the assistant to move the robot or take a photo
THEN no robot, arm or camera operation SHALL be attempted, and the assistant SHALL answer without claiming that the action was performed.

### Requirement: Startup does not depend on robot libraries

The backend SHALL start and serve requests in an environment where the robot messaging library is not installed. Starting up or handling chat SHALL NOT open a connection to the chassis or arm services and SHALL NOT run the camera capture command.

#### Scenario: Library absent

WHEN the backend is started from a production install that does not contain the robot messaging library
THEN it SHALL start successfully and `GET /health` SHALL return HTTP 200.

#### Scenario: No hardware access

WHEN the backend handles chat messages
THEN no connection to a robot or arm service and no camera command SHALL be attempted.
