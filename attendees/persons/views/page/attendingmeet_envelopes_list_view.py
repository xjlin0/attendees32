import re

from django.contrib.auth.decorators import login_required
from django.http import HttpResponse
from django.shortcuts import render
from django.utils.decorators import method_decorator
from django.views.generic import ListView

from attendees.persons.models import Utility
from attendees.persons.services import FolkService
from attendees.users.authorization import RouteGuard


@method_decorator([login_required], name='dispatch')
class AttendingmeetEnvelopesListView(RouteGuard, ListView):
    queryset = []
    template_name = "persons/attendingmeet_envelopes_list_view.html"
    CSS_COLOR_RE = re.compile(r"^(?:#[0-9a-fA-F]{3,8}|[a-zA-Z]{1,20})$")
    CSS_LENGTH_RE = re.compile(r"^\d{1,4}(?:\.\d{1,2})?(?:rem|em|px|%|cm|mm|in|pt)$")

    @classmethod
    def _safe_css(cls, value, pattern, default):
        text = str(value or "").strip()
        return text if pattern.fullmatch(text) else default

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        show_paused = self.request.GET.get("showPaused")
        families = FolkService.folk_addresses_in_participations(
            meet_slug=self.request.GET.get("meet"),
            user_organization=self.request.user.organization,
            show_paused=show_paused,
            division_slugs=self.request.GET.getlist('divisions', []),
        ) if self.request.user.privileged() else []

        context.update({
            'report_titles': self.request.GET.get('reportTitle', ''),
            'report_dates': self.request.GET.get('reportDate', ''),
            'sender_color': self._safe_css(self.request.GET.get('senderColor'), self.CSS_COLOR_RE, '#000000'),
            'sender_inner_width': self._safe_css(self.request.GET.get('senderInnerWidth'), self.CSS_LENGTH_RE, '17rem'),
            'sender_outer_width': self._safe_css(self.request.GET.get('senderOuterWidth'), self.CSS_LENGTH_RE, '19rem'),
            'meet_slug': self.request.GET.get('meet', ''),
            'families': families,
            'newLines': range(Utility.bounded_int(self.request.GET.get('newLines', '2') or '0', 2, 0, 50)),
            'attendee_url': '/persons/attendee/',
        })
        return context

    def render_to_response(self, context, **kwargs):
        if self.request.user.privileged():  # data_admins and counselor
            return render(self.request, self.get_template_names()[0], context)
        else:
            return HttpResponse(
                "Based on your organization's settings, you do not have permissions to visit this!",
                status=403,
            )


attendingmeet_envelopes_list_view = AttendingmeetEnvelopesListView.as_view()
