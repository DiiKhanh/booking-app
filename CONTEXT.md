# StayEase

Hotel booking platform: guests book hotel rooms, owners manage their hotels, admins moderate the marketplace.

## Language

### People

**Guest**:
A user who searches hotels and creates bookings.
_Avoid_: Customer, user (when role-specific), tenant

**Owner**:
A user who owns one or more Hotels and manages their Rooms, Bookings, and analytics.
_Avoid_: Hotelier, property manager, host

**Admin**:
A user who approves or rejects new Hotels and moderates users and bookings platform-wide.
_Avoid_: Moderator, staff

### Catalog

**Hotel**:
A property owned by an Owner. Exists only after Admin approval; starts as `pending`.
_Avoid_: Property, accommodation

**Room**:
A bookable room type within a Hotel, priced per night.
_Avoid_: Unit, listing

**Inventory**:
Per-Room, per-date availability counters: total units vs booked count. A date is bookable while `booked_count < total_inventory`.
_Avoid_: Availability, stock

### Booking

**Booking**:
A Guest's reservation of one Room over a date range, moving through the lifecycle `pending → awaiting_payment → processing → confirmed`, with terminal states `failed`, `cancelled`, `refunded`.
_Avoid_: **Reservation** (legacy name still present in web/mobile client code; rename on touch)

**Payment**:
The money record tied to a Booking, processed asynchronously through the payment saga with its own lifecycle (`pending → processing → succeeded | failed | timed_out`).
_Avoid_: Transaction, charge

### Community & messaging

**Review**:
A Guest's rating and comment on a Hotel, allowed only when backed by a confirmed Booking.
_Avoid_: Feedback, rating (standalone)

**Notification**:
A typed, per-user record of a domain event (booking confirmed/failed/cancelled, payment outcome), delivered in-app and over WebSocket.
_Avoid_: Alert, push

**Conversation**:
A chat thread between a Guest and an Owner (optionally anchored to a Hotel or Booking), or an Admin broadcast.
_Avoid_: Chat, thread
