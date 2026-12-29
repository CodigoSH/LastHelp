package web

import (
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/session"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/twostep"
	"git.codigosh.com/CodigoSH/LastHelp/internal/platform/database"
)

// endSignIns closes every session of the account but keep, and every sign-in
// stopped at the code: what was opened with the credentials as they were. With
// keep empty nothing stays. It says how many sessions it closed.
func endSignIns(db database.Execer, userID int64, keep string) (int64, error) {
	if err := (twostep.Store{DB: db}).DropChallenges(userID); err != nil {
		return 0, err
	}
	sessions := session.Store{DB: db}
	if keep == "" {
		return 0, sessions.DeleteAllFor(userID)
	}
	return sessions.CloseOthers(userID, keep)
}

// DropDevices removes the ways into an account that do not ask for its
// password: its passkeys, and the browsers that are told what arrives. For a
// password reset by somebody else, which is how an account is taken back.
func DropDevices(db database.Execer, userID int64) error {
	for _, q := range []string{`DELETE FROM passkey WHERE user_id = ?`, `DELETE FROM push_subscription WHERE user_id = ?`} {
		if _, err := db.Exec(q, userID); err != nil {
			return err
		}
	}
	return nil
}
