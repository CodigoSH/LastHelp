package web

import (
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"testing"
)

// The two addresses a list of channels is read from.
const (
	serverList = "/api/notifications"
	atlasList  = "/api/orgs/acme/repos/atlas"
)

// channelsOn reads a list: the server's, or a project's from its page. Empty for
// somebody who may not read it.
func channelsOn(t *testing.T, i *instance, list string) []channelView {
	t.Helper()
	path := list
	if list != serverList {
		path += "/panel"
	}
	resp := i.do(http.MethodGet, path, nil)
	defer func() { _ = resp.Body.Close() }()
	var got struct {
		Channels []channelView `json:"channels"`
	}
	if resp.StatusCode == http.StatusOK {
		raw, err := io.ReadAll(resp.Body)
		if err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal(raw, &got); err != nil {
			t.Fatalf("reading the channels of %s: %v", list, err)
		}
	}
	return got.Channels
}

// onlyChannel makes a list hold the one channel described, changing the one it
// has when it has one; an empty kind empties it. "updates", the server's notice
// about new versions, travels to its own address.
func onlyChannel(t *testing.T, i *instance, list string, in map[string]any) *http.Response {
	t.Helper()
	body := map[string]any{}
	for k, v := range in {
		if k != "updates" {
			body[k] = v
		}
	}
	have := channelsOn(t, i, list)
	var resp *http.Response
	keep := func(next *http.Response) {
		if resp != nil {
			_ = resp.Body.Close()
		}
		resp = next
	}
	switch {
	case body["kind"] == "":
		for _, c := range have {
			keep(i.do(http.MethodDelete, list+"/channels/"+strconv.FormatInt(c.ID, 10), nil))
		}
	case len(have) > 0:
		keep(i.do(http.MethodPut, list+"/channels/"+strconv.FormatInt(have[0].ID, 10), body))
	default:
		keep(i.do(http.MethodPost, list+"/channels", body))
	}
	if updates, set := in["updates"]; set && (resp == nil || resp.StatusCode < http.StatusMultipleChoices) {
		keep(i.do(http.MethodPut, serverList, map[string]any{"updates": updates}))
	}
	if resp == nil {
		keep(i.do(http.MethodGet, serverList, nil))
	}
	// Adding answers 201 and changing 200; to these tests both are "saved".
	if resp.StatusCode == http.StatusCreated {
		resp.StatusCode = http.StatusOK
	}
	return resp
}

// tryChannel presses a list's test button on the form as given, about the
// channel it already has when it has one.
func tryChannel(t *testing.T, i *instance, list string, in map[string]any) *http.Response {
	t.Helper()
	body := map[string]any{}
	for k, v := range in {
		body[k] = v
	}
	if have := channelsOn(t, i, list); len(have) > 0 {
		body["id"] = have[0].ID
	}
	path := list + "/channels/test"
	if list == serverList {
		path = list + "/test"
	}
	return i.do(http.MethodPost, path, body)
}
