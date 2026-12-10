package request

// CreateBookingRequest contains fields for creating a new booking.
// UserID is intentionally absent — it is taken from the JWT context.
type CreateBookingRequest struct {
	RoomID    int    `json:"room_id" binding:"required"`
	StartDate string `json:"start_date" binding:"required"`
	EndDate   string `json:"end_date" binding:"required"`
}
