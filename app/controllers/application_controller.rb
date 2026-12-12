# Copyright (C) 2013 Devin Breen
# This file is part of dogtag <https://github.com/chiditarod/dogtag>.
#
# dogtag is free software: you can redistribute it and/or modify
# it under the terms of the GNU General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# dogtag is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with dogtag.  If not, see <http://www.gnu.org/licenses/>.
# Base for the few HTML controllers left (the 404 page). The racer UI is the SPA and the JSON API
# has its own base class (Api::V1::BaseController).
class ApplicationController < ActionController::Base
  protect_from_forgery with: :exception

  helper_method :current_user

  private

  # Authlogic would save users.last_request_at on every authenticated request, and its
  # before_save reset_perishable_token would rotate a pending password reset token.
  # Nothing reads last_request_at.
  def last_request_update_allowed? = false

  def current_user
    return @current_user if defined? @current_user
    @current_user = UserSession.find && UserSession.find.record
  end
end
