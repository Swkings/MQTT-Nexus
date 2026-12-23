package desktop

import (
	"context"

	"github.com/Swkings/MQTT-Nexus/internal/updater"
	"github.com/wailsapp/wails/v3/pkg/application"
)

func (s *Service) CheckForUpdates(ctx context.Context) (updater.Update, error) {
	return s.updates.Check(ctx)
}

func (s *Service) InstallUpdate(ctx context.Context, version string) error {
	return s.updates.Install(ctx, version, func(progress updater.Progress) {
		application.Get().Event.Emit("update:progress", progress)
	})
}
